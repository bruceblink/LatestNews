// Inspect an already-extracted desktop package; never install or launch it.
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { join, resolve } from "node:path";
import { lstat, readdir, readFile } from "node:fs/promises";
import { uncache, statFile, listPackage, extractFile } from "@electron/asar";

import { builtinCrawlerPlugins } from "../../crawler-platform/builtin-plugins";
import { parseCrawlerPluginManifest } from "../../crawler-platform/sdk/manifest";
import { parseCrawlerJson, verifyCrawlerPluginArtifact } from "../../crawler-platform/host/plugin-package";

const sourceRoot = resolve(import.meta.dirname, "../..");
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const licenses = ["LICENSE", "LICENSE.md", "LICENSES/GPL-3.0-only.txt", "LICENSES/AGPL-3.0-only.txt"];

async function directory(path: string) {
    if (!(await lstat(path)).isDirectory()) throw new Error("Expected a regular directory: " + path);
}

async function file(path: string) {
    const info = await lstat(path);
    if (!info.isFile() || info.size === 0) throw new Error("Expected a nonempty regular file: " + path);
    return readFile(path);
}

/** Checks packaging structure and content against this checkout, not publisher signatures. */
export async function verifyDesktopPackage(resources: string, repository = sourceRoot) {
    const root = resolve(resources);
    const archive = join(root, "app.asar");
    await directory(root);
    const archiveInfo = await lstat(archive);
    if (!archiveInfo.isFile() || archiveInfo.size === 0) throw new Error("Expected a regular app.asar.");
    const packageVersion = JSON.parse(await readFile(join(repository, "package.json"), "utf8")).version;
    function packed(relative: string) {
        const info = statFile(archive, relative, false);
        if (!("size" in info) || info.unpacked || info.size === 0) {
            throw new Error("Required ASAR entry must be a nonempty packed file: " + relative);
        }
        const bytes = extractFile(archive, relative, false);
        if (bytes.length !== info.size) throw new Error("Truncated ASAR entry: " + relative);
        return bytes;
    }
    let appSha256: string;
    // ASAR caches headers by path. Never reuse a stale header for a changed archive.
    uncache(archive);
    try {
        const manifest = JSON.parse(packed("package.json").toString("utf8"));
        if (
            manifest.name !== "latestnews-desktop" ||
            manifest.version !== packageVersion ||
            manifest.license !== "GPL-3.0-only" ||
            manifest.main !== "main/main.cjs" ||
            !manifest.dependencies ||
            Array.isArray(manifest.dependencies) ||
            typeof manifest.dependencies !== "object" ||
            Object.keys(manifest.dependencies).length !== 0
        ) {
            throw new Error(
                "Desktop package identity, version, license, entry or dependencies do not match the checkout."
            );
        }
        const names = listPackage(archive, { isPack: false }).map((name) =>
            name.replace(/\\/g, "/").replace(/^\/+/, "")
        );
        if (names.some((name) => name === "node_modules" || name.startsWith("node_modules/"))) {
            throw new Error("Desktop app.asar unexpectedly contains node_modules.");
        }
        if (
            names.some(
                (name) =>
                    name === "crawler-platform/builtin-plugins" || name.startsWith("crawler-platform/builtin-plugins/")
            )
        ) {
            throw new Error("Builtin crawler packages must reside outside app.asar.");
        }
        for (const entry of ["main/main.cjs", "preload/preload.cjs", "renderer/index.html", "README.txt"])
            packed(entry);
        for (const entry of licenses) {
            if (!packed(entry).equals(await readFile(join(repository, entry)))) {
                throw new Error("Packaged license differs from the checkout: " + entry);
            }
        }
        appSha256 = digest(await file(archive));
    } finally {
        uncache(archive);
    }
    const crawlerRoot = join(root, "crawler-platform");
    const runtimeRoot = join(crawlerRoot, "runtime");
    const pluginRoot = join(crawlerRoot, "builtin-plugins");
    await directory(crawlerRoot);
    await directory(runtimeRoot);
    await directory(pluginRoot);
    const worker = await file(join(runtimeRoot, "worker-entry.mjs"));
    if (!worker.equals(await readFile(join(repository, "crawler-platform/runtime/worker-entry.mjs")))) {
        throw new Error("Packaged crawler worker differs from the checkout.");
    }
    await file(join(root, "icon.png"));
    await file(join(root, "icon.ico"));
    const expected = builtinCrawlerPlugins.map((plugin) => plugin.id).sort();
    const actual = (await readdir(pluginRoot)).sort();
    if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
        throw new Error("Packaged builtin crawler set does not match the current catalog.");
    }
    const plugins = [];
    for (const plugin of builtinCrawlerPlugins) {
        const path = join(pluginRoot, plugin.id);
        await directory(path);
        const manifest = parseCrawlerPluginManifest(
            parseCrawlerJson((await file(join(path, "manifest.json"))).toString("utf8"), "packaged plugin manifest")
        );
        const source = parseCrawlerPluginManifest(
            parseCrawlerJson(
                (
                    await readFile(
                        join(repository, "crawler-platform/plugins", plugin.sourceDirectory, "manifest.json")
                    )
                ).toString("utf8"),
                "source plugin manifest"
            )
        );
        // Bundling changes the entry to plugin.mjs; permissions, versions, limits,
        // source descriptors and target set must remain exactly the normalized manifest.
        if (
            manifest.id !== plugin.id ||
            !manifest.targets.includes("electron") ||
            JSON.stringify(manifest) !== JSON.stringify({ ...source, entry: "plugin.mjs" })
        ) {
            throw new Error("Packaged plugin manifest differs from the checkout: " + plugin.id);
        }
        await file(join(path, "artifact.json"));
        await file(join(path, "plugin.mjs"));
        const artifact = verifyCrawlerPluginArtifact(path, manifest, { required: true });
        plugins.push({ id: plugin.id, version: manifest.version, sha256: artifact!.pluginSha256 });
    }
    return {
        status: "pass",
        scope: "local extracted desktop package content; not installation, runtime, signing or release acceptance",
        version: packageVersion,
        appAsarSha256: appSha256,
        appAsarBytes: archiveInfo.size,
        workerSha256: digest(worker),
        plugins,
    };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    if (process.argv.length !== 3 || !process.argv[2].trim()) {
        throw new Error("Usage: tsx scripts/performance/c6-desktop-package-smoke.ts <extracted-resources-directory>");
    }
    console.log(JSON.stringify(await verifyDesktopPackage(process.argv[2]), null, 2));
}
