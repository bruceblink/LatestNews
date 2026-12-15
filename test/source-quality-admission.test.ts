import { it, expect, describe } from "vitest";

import { parseSourceQualityDeploymentProof } from "../shared/source-quality-deployment";
import { createSourceQualityAdmissionReport } from "../shared/source-quality-admission";

import type { SourceQualitySampleRecord } from "../shared/source-quality-sampling";

const minute = 60_000;
const start = Date.parse("2026-12-01T00:00:00Z");
const source = { id: "anquanke", kind: "rss", purpose: "RSS adapter" } as const;
const origin = "https://12345678.latestnews.pages.dev";
const proof = {
    success: true,
    result: {
        id: "12345678-1234-4234-8234-123456789abc",
        short_id: "12345678",
        project_name: "latestnews",
        url: origin,
        is_skipped: false,
        latest_stage: { name: "deploy", status: "success", ended_on: "2026-11-30T00:00:00Z" },
        deployment_trigger: { type: "github:push", metadata: { commit_hash: "a".repeat(40), commit_dirty: false } },
        source: { type: "github", config: { owner: "bruceblink", repo_name: "LatestNews" } },
    },
};
const deployment = () => parseSourceQualityDeploymentProof(proof);
const report = (records: SourceQualitySampleRecord[], pinned = deployment()) =>
    createSourceQualityAdmissionReport(records, {
        deployment: pinned,
        expectedSources: [source],
        generatedAt: start + 8 * 24 * 60 * minute,
    });

function samples(count = 169): SourceQualitySampleRecord[] {
    const run = {
        id: "2c16d6a6-4fc1-47cc-a95c-30b09173a516",
        startedAt: start,
        commit: "b".repeat(40),
        workingTreeDirty: false,
        nodeVersion: "v24.24.0",
        intervalMs: 60 * minute,
        timeoutMs: 20_000,
        responseContractVersion: 1 as const,
        deployment: deployment(),
    };
    return Array.from({ length: count }, (_, i) => {
        const sampledAt = start + i * 60 * minute + 20;
        return {
            sampledAt,
            origin,
            sourceId: source.id,
            kind: source.kind,
            purpose: source.purpose,
            durationMs: 20,
            status: "success",
            httpStatus: 200,
            itemCount: 2,
            newestPublishedAt: sampledAt - minute,
            freshnessMs: minute,
            run,
            round: i + 1,
        };
    });
}

describe("C5 source quality deployment admission", () => {
    it("requires a clean successful GitHub deployment with its exact immutable Pages URL", () => {
        expect(deployment()).toMatchObject({
            origin,
            sourceCommit: "a".repeat(40),
            repository: "bruceblink/LatestNews",
        });
        expect(
            parseSourceQualityDeploymentProof({
                ...proof,
                result: { ...proof.result, url: "https://12345678.latestnews-6sz.pages.dev" },
            }).origin
        ).toBe("https://12345678.latestnews-6sz.pages.dev");
        for (const changes of [
            { url: "https://latestnews.pages.dev" },
            { url: "https://main.latestnews.pages.dev" },
            { url: origin + "/api" },
            { url: origin + "?redirect=elsewhere" },
            { url: "https://87654321.latestnews.pages.dev" },
            { deployment_trigger: { ...proof.result.deployment_trigger, type: "ad_hoc" } },
            { is_skipped: true },
            { latest_stage: { ...proof.result.latest_stage, status: "failure" } },
            {
                deployment_trigger: {
                    ...proof.result.deployment_trigger,
                    metadata: { commit_hash: "a".repeat(40), commit_dirty: true },
                },
            },
        ]) {
            expect(() =>
                parseSourceQualityDeploymentProof({ ...proof, result: { ...proof.result, ...changes } })
            ).toThrow();
        }
    });

    it("admits an exact seven-day healthy window without equating sampler and deployment commits", () => {
        const result = report(samples());
        expect(result.status).toBe("eligible-for-review");
        expect(result.sources[0]).toMatchObject({ sampleCount: 169, freshnessCoverage: 1, status: "passing" });
    });

    it("retains legacy sampler records for description only, not admission", () => {
        const legacy = samples().map((record) => ({
            ...record,
            run: { ...record.run!, responseContractVersion: undefined },
        }));
        expect(report(legacy)).toMatchObject({ status: "blocked", admittedCount: 0, invalidCount: 169 });
    });

    it("deduplicates identical copies, but blocks conflicting repeated run/round records", () => {
        const records = samples();
        const copy = { ...records[0]! };
        expect(report([...records, copy]).duplicateCount).toBe(1);
        expect(report([...records, copy]).sources[0]?.sampleCount).toBe(169);
        expect(() => report([...records, { ...copy, status: "error", itemCount: 0 }])).toThrow(/conflict/i);
    });

    it("blocks unpinned records, mixed deployments and overlapping sampling runs at the same origin", () => {
        const records = samples();
        const first = records[0]!;
        expect(report([...records, { ...first, run: undefined, round: undefined }]).status).toBe("blocked");
        expect(
            report(
                records.map((r, i) =>
                    i === 1
                        ? {
                              ...r,
                              run: {
                                  ...r.run!,
                                  id: "3c16d6a6-4fc1-47cc-a95c-30b09173a516",
                                  deployment: { ...deployment(), sourceCommit: "c".repeat(40) },
                              },
                          }
                        : r
                )
            ).status
        ).toBe("blocked");
        const overlapping = { ...first, run: { ...first.run!, id: "4c16d6a6-4fc1-47cc-a95c-30b09173a516" } };
        expect(report([...records, overlapping]).status).toBe("blocked");
    });

    it("requires enough samples, actual time span and adequate timestamp coverage", () => {
        expect(report(samples(95)).status).toBe("insufficient-data");
        expect(report(samples(168)).status).toBe("insufficient-data");
        const missing = samples().map((r, i) =>
            i === 0 ? r : { ...r, newestPublishedAt: undefined, freshnessMs: undefined }
        );
        expect(report(missing).status).toBe("blocked");
        expect(report(missing).sources[0]?.freshnessCoverage).toBeCloseTo(1 / 169);
    });

    it("reports item-level coverage separately without changing the sample-level gate", () => {
        const records = samples().map((record, i) => ({
            ...record,
            itemCount: 30,
            publishedItemCount: 1,
            ...(i === 0 ? { status: "stale-cache" as const } : {}),
            ...(i === 1 ? { publishedItemCount: undefined } : {}),
        }));
        const result = report(records);
        expect(result.status).toBe("eligible-for-review");
        expect(result.sources[0]).toMatchObject({
            freshnessCoverage: 168 / 169,
            publicationTimeCoverage: {
                measuredNonEmptySampleCount: 167,
                unmeasuredNonEmptySampleCount: 1,
                measuredItemCount: 167 * 30,
                unmeasuredItemCount: 30,
                publishedItemCount: 167,
                missingPublicationTimeItemCount: 167 * 29,
                measuredItemCoverage: 1 / 30,
            },
        });
    });

    it("blocks impossible per-item counts without invalidating prior contract-valid records", () => {
        const records = samples();
        expect(report(records).status).toBe("eligible-for-review");
        expect(report(records.map((r, i) => (i === 0 ? { ...r, publishedItemCount: 3 } : r)))).toMatchObject({
            status: "blocked",
            invalidCount: 1,
        });
        expect(report(records.map((r, i) => (i === 0 ? { ...r, publishedItemCount: 0 } : r)))).toMatchObject({
            status: "blocked",
            invalidCount: 1,
        });
    });

    it("retains fallback and failed attempts in denominators and rejects impossible freshness", () => {
        const degraded = samples().map((r, i) => (i < 30 ? { ...r, status: "degraded-cache" as const } : r));
        expect(report(degraded).sources[0]?.successRate).toBeCloseTo(139 / 169);
        expect(report(degraded).status).toBe("blocked");
        const badTime = samples().map((r, i) => (i === 1 ? { ...r, freshnessMs: 0 } : r));
        expect(report(badTime).status).toBe("blocked");
    });
});
