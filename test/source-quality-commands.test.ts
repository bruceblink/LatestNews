import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { it, expect, describe, afterAll, beforeAll } from "vitest";
import { rm, mkdtemp, readFile, writeFile } from "node:fs/promises";

import { parseSourceQualitySampleRecords } from "../shared/source-quality-records";

const execute = promisify(execFile);
const sampleScript = resolve("scripts/performance/source-quality-sample.ts");
const reportScript = resolve("scripts/performance/source-quality-report.ts");
const server = createServer((_request, response) => {
    response.setHeader("content-type", "application/json");
    const now = Date.now();
    response.end(
        JSON.stringify({
            data: {
                id: "anquanke",
                status: "success",
                updatedTime: now,
                items: [{ id: "1", title: "Article", url: "https://example.test/news", pubDate: now - 1_000 }],
            },
            meta: {
                sourceId: "anquanke",
                status: "success",
                generatedAt: now,
                itemCount: 1,
                unfilteredItemCount: 1,
                limit: 30,
            },
            errors: [],
        })
    );
});
let directory: string;
let origin: string;

// Exercise the real CLI processes against a deterministic loopback endpoint, without public traffic.
beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "latestnews-quality-"));
    await new Promise<void>((resolvePromise) => server.listen(0, "127.0.0.1", resolvePromise));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing loopback test server address.");
    origin = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
    await new Promise<void>((resolvePromise, reject) =>
        server.close((error) => (error ? reject(error) : resolvePromise()))
    );
    if (directory && resolve(directory).startsWith(join(tmpdir(), "latestnews-quality-"))) {
        await rm(directory, { recursive: true, force: true });
    }
});

describe("source quality commands", () => {
    it("persists run metadata and reports an inclusive window through the CLI", async () => {
        const input = join(directory, "samples.jsonl");
        await run(sampleScript, [
            "--",
            "--origin",
            origin,
            "--source",
            "anquanke,anquanke",
            "--samples",
            "2",
            "--interval-ms",
            "0",
            "--output",
            input,
        ]);
        const records = parseSourceQualitySampleRecords(await readFile(input, "utf8"));

        expect(records).toHaveLength(2);
        expect(records.map((record) => record.round)).toEqual([1, 2]);
        expect(records[0]!.run).toMatchObject({
            nodeVersion: process.version,
            intervalMs: 0,
            timeoutMs: 20_000,
            responseContractVersion: 1,
        });
        expect(
            records.every(
                (record) => record.status === "success" && record.itemCount === 1 && record.publishedItemCount === 1
            )
        ).toBe(true);
        expect(records[1]!.run).toEqual(records[0]!.run);

        const output = join(directory, "report.json");
        await run(reportScript, [
            "--input",
            input,
            "--output",
            output,
            "--origin",
            `${origin}/`,
            "--from",
            new Date(records[0]!.sampledAt).toISOString(),
            "--to",
            new Date(records[1]!.sampledAt).toISOString(),
        ]);
        const report = JSON.parse(await readFile(output, "utf8"));

        expect(report).toMatchObject({
            sampleCount: 2,
            origins: [origin],
            unattributedSampleCount: 0,
            acceptance: { status: "not-evaluated" },
            samplingRuns: [records[0]!.run],
        });
        expect(report.sources).toHaveLength(11);
        expect(report.sources.find((source: { sourceId: string }) => source.sourceId === "anquanke")).toMatchObject({
            publicationTimeCoverage: {
                measuredItemCount: 2,
                publishedItemCount: 2,
                measuredItemCoverage: 1,
                unmeasuredItemCount: 0,
            },
        });
        expect(
            report.sources.every(
                (source: { assessment: { status: string } }) => source.assessment.status === "insufficient-data"
            )
        ).toBe(true);
    });

    it("rejects high-frequency HTTPS sampling before making a request", async () => {
        await expect(run(sampleScript, ["--origin", "https://news.example.com", "--interval-ms", "0"])).rejects.toThrow(
            "at least 900000 ms"
        );
    });

    it("rejects a mutable origin before sampling and exposes strict admission separately", async () => {
        const pinnedOrigin = "https://12345678.latestnews-6sz.pages.dev";
        const proofPath = join(directory, "deployment.json");
        const input = join(directory, "pinned-samples.jsonl");
        const output = join(directory, "pinned-report.json");
        await writeFile(
            proofPath,
            JSON.stringify({
                success: true,
                result: {
                    id: "12345678-1234-4234-8234-123456789abc",
                    short_id: "12345678",
                    project_name: "latestnews",
                    url: pinnedOrigin,
                    is_skipped: false,
                    latest_stage: { name: "deploy", status: "success", ended_on: "2020-01-01T00:00:00Z" },
                    deployment_trigger: {
                        type: "github:push",
                        metadata: { commit_hash: "a".repeat(40), commit_dirty: false },
                    },
                    source: { type: "github", config: { owner: "bruceblink", repo_name: "LatestNews" } },
                },
            })
        );
        await expect(run(sampleScript, ["--deployment-proof", proofPath, "--origin", origin])).rejects.toThrow(
            "does not match the pinned deployment proof"
        );
        await writeFile(input, "");
        await expect(
            run(reportScript, ["--deployment-proof", proofPath, "--input", input, "--output", output])
        ).rejects.toMatchObject({ code: 2 });
        const report = JSON.parse(await readFile(output, "utf8"));
        expect(report.acceptance).toMatchObject({
            status: "insufficient-data",
            deployment: { origin: pinnedOrigin },
            admittedCount: 0,
        });
        expect(report.acceptance.sources).toHaveLength(11);
        await expect(
            run(reportScript, [
                "--deployment-proof",
                proofPath,
                "--origin",
                origin,
                "--input",
                input,
                "--output",
                output,
            ])
        ).rejects.toThrow("does not match the pinned deployment proof");
    });

    it("requires explicit timezone information for report boundaries", async () => {
        await expect(run(reportScript, ["--from", "2026-10-24T12:00:00"])).rejects.toThrow("explicit timezone");
    });
});

function run(script: string, args: string[]) {
    return execute(process.execPath, ["--import", "tsx", script, ...args], {
        cwd: process.cwd(),
        encoding: "utf8",
        timeout: 15_000,
        windowsHide: true,
    });
}
