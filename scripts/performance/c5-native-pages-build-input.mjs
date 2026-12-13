import { join, resolve } from "node:path";
import { readFile } from "node:fs/promises";

import { validateNativePagesTarget } from "./c5-native-pages-wrapper.mjs";

const targetFields = ["projectName", "databaseId", "sourceCommit", "branch", "productionDatabaseIds", "gateSha256"];

/** Resolve an explicitly supplied target (relative to the isolated checkout).
 * Retain the historical dedicated branch file as a compatibility fallback.
 * Never read a private gate token or infer a target from production config.
 */
export async function loadNativePagesBuildTarget(root, env = process.env) {
    const targetPath = env.C5_NATIVE_TARGET_FILE
        ? resolve(root, env.C5_NATIVE_TARGET_FILE)
        : join(root, "c5-native-target.json");
    let target;
    try {
        target = JSON.parse(await readFile(targetPath, "utf8"));
    } catch {
        throw new Error(
            "C5 native build requires a valid C5_NATIVE_TARGET_FILE (or dedicated branch c5-native-target.json)."
        );
    }
    if (
        !target ||
        typeof target !== "object" ||
        Array.isArray(target) ||
        Object.keys(target).length !== targetFields.length ||
        targetFields.some((field) => !Object.hasOwn(target, field)) ||
        targetFields.some((field) => field !== "productionDatabaseIds" && typeof target[field] !== "string") ||
        !Array.isArray(target.productionDatabaseIds) ||
        target.productionDatabaseIds.some((id) => typeof id !== "string")
    ) {
        throw new Error("C5 native build target must contain only the documented identity fields and gate SHA-256.");
    }
    const config = JSON.parse(await readFile(join(root, "wrangler.json"), "utf8"));
    validateNativePagesTarget(config, target);
    if (env.CF_PAGES_BRANCH && env.CF_PAGES_BRANCH !== target.branch) {
        throw new Error("Unexpected C5 deployment branch.");
    }
    return target;
}
