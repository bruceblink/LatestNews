import { parse } from "yaml";
import { posix } from "node:path";
import { readFileSync } from "node:fs";
import { it, expect, describe } from "vitest";

type Workflow = {
    on: Record<string, { branches?: string[]; paths?: string[] } | null>;
    jobs: Record<
        string,
        {
            needs?: string | string[];
            if?: string;
            outputs?: Record<string, string>;
            steps: Array<{ id?: string; name?: string; run?: string; if?: string; uses?: string }>;
        }
    >;
};

function readWorkflow(name: string): Workflow {
    return parse(readFileSync(new URL("../.github/workflows/" + name + ".yml", import.meta.url), "utf8"));
}

// This regression model covers the subset of GitHub path-filter syntax used here.
function matches(paths: string[], path: string): boolean {
    let included = false;
    for (const pattern of paths) {
        const negative = pattern.startsWith("!");
        if (posix.matchesGlob(path, negative ? pattern.slice(1) : pattern)) included = !negative;
    }
    return included;
}

const desktop = readWorkflow("electron-desktop");
const e2e = readWorkflow("e2e");
const guard = readWorkflow("release-guard");
const release = readWorkflow("release");
const nightly = readWorkflow("nightly");

function commands(workflow: Workflow, job: string): string {
    return workflow.jobs[job].steps.map((step) => step.run ?? "").join("\n");
}

describe("CI trigger and release gate policy", () => {
    it("keeps package version changes eligible for all three exact-main release gates", () => {
        for (const workflow of [desktop, e2e, guard]) {
            for (const event of ["push", "pull_request"]) {
                expect(workflow.on[event]?.branches).toEqual(["main"]);
                expect(matches(workflow.on[event]?.paths ?? [], "package.json")).toBe(true);
            }
            expect(workflow.on.push?.paths).toEqual(workflow.on.pull_request?.paths);
        }
    });

    it("does not launch normal build or E2E jobs for docs, screenshots or release-only Python changes", () => {
        for (const path of [
            "README.md",
            "CHANGELOG.md",
            "DEVELOPMENT_PLAN.md",
            "docs/deployment.md",
            "screenshots/desktop.png",
            ".vscode/settings.json",
            "scripts/prepare_release_tag.py",
            "tests/test_prepare_release_tag.py",
            "crawler-platform/README.md",
        ]) {
            expect(matches(desktop.on.push!.paths!, path), path).toBe(false);
            expect(matches(e2e.on.push!.paths!, path), path).toBe(false);
        }
        expect(matches(guard.on.push!.paths!, "scripts/prepare_release_tag.py")).toBe(true);
        expect(matches(guard.on.push!.paths!, "tests/test_prepare_release_tag.py")).toBe(true);
        expect(matches(guard.on.push!.paths!, "README.md")).toBe(false);
    });

    it("keeps runtime, dependency, license, compiler and E2E inputs covered", () => {
        for (const path of [
            "src/main.tsx",
            "server/database/cache-store.ts",
            "shared/source-api.ts",
            "electron/main.ts",
            "crawler-platform/runtime/worker-entry.mjs",
            "public/icons/source.png",
            "tools/generate-sources.ts",
            "patches/dependency.patch",
            "scripts/source.ts",
            "scripts/prepare-electron-package.mjs",
            "scripts/crawler/docker-host-smoke.ts",
            "pnpm-lock.yaml",
            ".nvmrc",
            "vite-nitro.ts",
            "tsconfig.node.json",
            "electron.vite.config.ts",
            "wrangler.json",
            "Dockerfile",
            "LICENSE",
            "LICENSE.md",
            "LICENSES/GPL-3.0-only.txt",
            "e2e/feed-resilience.e2e.spec.ts",
            "electron-e2e/app.e2e.spec.ts",
            "test/fixtures/crawler-server-smoke/manifest.json",
        ]) {
            expect(matches(desktop.on.push!.paths!, path), path).toBe(true);
            expect(matches(e2e.on.push!.paths!, path), path).toBe(true);
        }
        expect(matches(desktop.on.push!.paths!, "test/source-api.test.ts")).toBe(true);
        expect(matches(e2e.on.push!.paths!, "test/source-api.test.ts")).toBe(false);
        expect(matches(desktop.on.push!.paths!, "scripts/performance/c5-live-source-pilot.ts")).toBe(true);
        expect(matches(e2e.on.push!.paths!, "scripts/performance/c5-live-source-pilot.ts")).toBe(false);
    });

    it("retains checks and compiles without a duplicate Windows installer or duplicate unit suite", () => {
        const check = commands(desktop, "windows");
        for (const command of [
            "pnpm lint:check",
            "pnpm typecheck",
            "pnpm test --run",
            "pnpm typecheck:electron",
            "pnpm build",
            "pnpm electron:build",
            "node scripts/verify-license-bundle.mjs out electron",
        ])
            expect(check).toContain(command);
        expect(check).not.toContain("pnpm electron:package:win");
        expect(check).not.toContain("pnpm test:electron");
        expect(desktop.jobs.windows.steps.some((step) => step.uses?.includes("upload-artifact"))).toBe(false);
        // The four focused test files remain part of the existing full Vitest include.
        const config = readFileSync(new URL("../vitest.config.ts", import.meta.url), "utf8");
        expect(config).toContain('"test/**/*.test.ts"');
    });

    it("runs all E2E and crawler smoke checks with one shared Electron job", () => {
        expect(Object.keys(e2e.jobs)).toEqual(["web", "electron"]);
        expect(commands(e2e, "web")).toContain("pnpm test:e2e:web");
        for (const command of [
            "pnpm electron:build",
            "pnpm exec install-electron",
            "pnpm test:e2e:electron",
            "pnpm test:crawler:electron",
            "pnpm test:crawler:docker",
        ])
            expect(commands(e2e, "electron")).toContain(command);
        expect(e2e.jobs.electron.steps.filter((step) => step.run === "pnpm install --frozen-lockfile")).toHaveLength(1);
        for (const job of Object.values(e2e.jobs)) {
            for (const step of job.steps.filter((candidate) => candidate.uses?.includes("upload-artifact")))
                expect(step.if).toBe("failure()");
        }
    });

    it("keeps tag preflight on a non-skippable root and gates every release path explicitly", () => {
        const jobs = release.jobs;
        expect(jobs["prepare-tag"]).toBeUndefined();
        expect(jobs["release-context"].needs).toBeUndefined();
        expect(jobs["release-context"].if).toBeUndefined();
        expect(jobs["release-context"].steps.find((step) => step.id === "tag")?.if).toContain("workflow_dispatch");
        expect(jobs["release-context"].steps.find((step) => step.id === "context")?.if).toContain("created != 'true'");
        expect(jobs["release-context"].outputs?.mode).toContain("steps.mode.outputs.mode");
        for (const id of ["verify", "desktop", "web", "docker"]) {
            expect(jobs[id].if).toContain("!cancelled()");
            expect(jobs[id].if).toContain("needs.release-context.result == 'success'");
            expect(jobs[id].if).toContain("needs.release-context.outputs.mode == 'tag-build'");
        }
        expect(jobs.publish.if).toContain("!cancelled()");
        expect(jobs.publish.if).toContain("needs.release-context.outputs.mode == 'artifact-recovery'");
        expect(jobs.publish.if).toContain("needs.release-context.outputs.mode == 'tag-build'");
        for (const id of ["verify", "desktop", "web", "docker"])
            expect(jobs.publish.if).toContain("needs." + id + ".result == 'success'");
        expect(jobs["promote-latest"].if).toContain("!cancelled()");
        expect(jobs["promote-latest"].if).toContain("needs.publish.result == 'success'");
    });

    it("fails closed if mandatory release jobs are skipped instead of returning green", () => {
        const outcome = release.jobs["release-outcome"];
        expect(outcome?.if).toContain("!cancelled()");
        expect(outcome?.needs).toEqual([
            "release-context",
            "verify",
            "desktop",
            "web",
            "docker",
            "publish",
            "promote-latest",
        ]);
        expect(commands(release, "release-outcome")).toContain("python3 scripts/verify_release_outcome.py");
        expect(matches(guard.on.push!.paths!, "scripts/verify_release_outcome.py")).toBe(true);
        expect(matches(guard.on.push!.paths!, "tests/test_release_outcome.py")).toBe(true);
    });

    it("keeps the release matrix jobs, tag event and guarded nightly schedule", () => {
        expect(release.on.push).toMatchObject({ tags: ["v*"] });
        for (const job of ["release-context", "verify", "desktop", "web", "docker", "publish", "promote-latest"])
            expect(release.jobs[job]).toBeDefined();
        expect(commands(release, "verify")).toContain("pnpm test --run");
        expect(nightly.on.schedule).toBeDefined();
        const check = commands(nightly, "check_date");
        expect(check).toContain("--first-parent --since-as-filter='24 hours ago'");
        expect(check).toContain("should_run=false");
        expect(check).toContain("should_run=true");
    });
});
