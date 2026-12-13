import { join } from "node:path";
// Dedicated Git branch build command; never used by the normal Pages build.
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { rename, readdir, readFile, writeFile } from "node:fs/promises";

import { validateNativePagesTarget } from "./c5-native-pages-wrapper.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const readJson = async (path) => JSON.parse(await readFile(join(root, path), "utf8"));
const target = validateNativePagesTarget(await readJson("wrangler.json"), await readJson("c5-native-target.json"));
if (process.env.CF_PAGES_BRANCH && process.env.CF_PAGES_BRANCH !== target.branch)
    throw new Error("Unexpected C5 deployment branch.");
const build = spawnSync("pnpm", ["build:pages"], {
    cwd: root,
    env: { ...process.env, LATESTNEWS_SKIP_FAVICON_FETCH: "true" },
    stdio: "inherit",
});
if (build.status !== 0 || build.error) throw new Error("C5 Pages build failed.");
validateNativePagesTarget(await readJson("dist/_worker.js/wrangler.json"), target, true);
const directory = join(root, "dist", "_worker.js");
const app = await readFile(join(directory, "index.js"));
const artifactSha256 = createHash("sha256").update(app).digest("hex");
await rename(join(directory, "index.js"), join(directory, "application.js"));
const wrapper = await readFile(join(root, "scripts/performance/c5-native-pages-wrapper.mjs"), "utf8");
await writeFile(join(directory, "c5-wrapper.js"), wrapper);
await writeFile(
    join(directory, "index.js"),
    'import app from "./application.js";\nimport { createNativePagesWorker } from "./c5-wrapper.js";\n' +
        "export default createNativePagesWorker(app, " +
        JSON.stringify({ ...target, artifactSha256 }) +
        ");\n"
);
await writeFile(join(root, "dist", "_routes.json"), JSON.stringify({ version: 1, include: ["/*"], exclude: [] }));
// The production build artifacts are kept, but no application route is accessible
// without the gate. All paths except the explicit allowlist return 404.
console.log(
    JSON.stringify({
        scope: "isolated-native-pages",
        sourceCommit: target.sourceCommit,
        artifactSha256,
        workerModules: await readdir(directory),
    })
);
