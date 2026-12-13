import { tmpdir } from "node:os";
import { join } from "node:path";
import { rm, mkdtemp, writeFile } from "node:fs/promises";
import { it, expect, describe, afterEach, beforeEach } from "vitest";

import { loadNativePagesBuildTarget } from "../scripts/performance/c5-native-pages-build-input.mjs";

const target = {
    projectName: "latestnews-c5-native-20261213",
    databaseId: "11111111-1111-4111-8111-111111111111",
    sourceCommit: "a".repeat(40),
    branch: "test/c5-native-deploy-20261213",
    productionDatabaseIds: ["22222222-2222-4222-8222-222222222222"],
    gateSha256: "b".repeat(64),
};
const config = {
    name: target.projectName,
    pages_build_output_dir: "dist",
    d1_databases: [{ binding: "LATESTNEWS_DB", database_name: target.projectName, database_id: target.databaseId }],
};
let root: string;
const write = (name: string, value: unknown) => writeFile(join(root, name), JSON.stringify(value));

beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "latestnews-c5-build-input-"));
    await write("wrangler.json", config);
});

afterEach(async () => {
    await rm(root, { recursive: true, force: true });
});

describe("C5 native Pages build target admission", () => {
    it("loads the documented explicit target path instead of a legacy branch file", async () => {
        await write("external-target.json", target);
        await write("c5-native-target.json", {});
        expect(
            await loadNativePagesBuildTarget(root, { C5_NATIVE_TARGET_FILE: join(root, "external-target.json") })
        ).toEqual(target);
        expect(await loadNativePagesBuildTarget(root, { C5_NATIVE_TARGET_FILE: "external-target.json" })).toEqual(
            target
        );
    });

    it("preserves historical isolated branch target input", async () => {
        await write("c5-native-target.json", target);
        expect(await loadNativePagesBuildTarget(root, {})).toEqual(target);
    });

    it.each(["", " ", "\t\n"])(
        "rejects an explicitly blank target path (%j) even with a valid legacy target",
        async (value) => {
            await write("c5-native-target.json", target);
            await expect(loadNativePagesBuildTarget(root, { C5_NATIVE_TARGET_FILE: value })).rejects.toThrow(
                "C5_NATIVE_TARGET_FILE"
            );
        }
    );

    it("rejects an explicitly empty deployment branch rather than treating it as a local build", async () => {
        await write("c5-native-target.json", target);
        await expect(loadNativePagesBuildTarget(root, { CF_PAGES_BRANCH: "" })).rejects.toThrow(
            "Unexpected C5 deployment branch"
        );
        expect(await loadNativePagesBuildTarget(root, { CF_PAGES_BRANCH: target.branch })).toEqual(target);
    });

    it("fails clearly before build if the explicit target is missing or malformed, without falling back", async () => {
        await write("c5-native-target.json", target);
        await expect(loadNativePagesBuildTarget(root, { C5_NATIVE_TARGET_FILE: "missing.json" })).rejects.toThrow(
            "C5_NATIVE_TARGET_FILE"
        );
        await writeFile(join(root, "invalid.json"), "not JSON");
        await expect(loadNativePagesBuildTarget(root, { C5_NATIVE_TARGET_FILE: "invalid.json" })).rejects.toThrow(
            "C5_NATIVE_TARGET_FILE"
        );
    });

    it("rejects extra fields and non-string identity values before embedding the target", async () => {
        await write("target.json", { ...target, gateToken: "do-not-embed" });
        await expect(loadNativePagesBuildTarget(root, { C5_NATIVE_TARGET_FILE: "target.json" })).rejects.toThrow(
            "only the documented identity fields"
        );
        await write("target.json", { ...target, gateSha256: [target.gateSha256] });
        await expect(loadNativePagesBuildTarget(root, { C5_NATIVE_TARGET_FILE: "target.json" })).rejects.toThrow();
    });

    it("still rejects production configuration, production UUIDs and wrong deployment branches", async () => {
        await write("target.json", target);
        const env = { C5_NATIVE_TARGET_FILE: "target.json" };
        await expect(loadNativePagesBuildTarget(root, { ...env, CF_PAGES_BRANCH: "main" })).rejects.toThrow(
            "Unexpected C5 deployment branch"
        );
        await write("wrangler.json", { ...config, name: "latestnews" });
        await expect(loadNativePagesBuildTarget(root, env)).rejects.toThrow("isolated deployment configuration");
        await write("wrangler.json", config);
        await write("target.json", { ...target, productionDatabaseIds: [target.databaseId] });
        await expect(loadNativePagesBuildTarget(root, env)).rejects.toThrow("isolated deployment configuration");
    });
});
