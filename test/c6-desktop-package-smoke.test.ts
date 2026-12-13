import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { it, expect, describe, afterEach, beforeEach } from "vitest";
import { rm, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { uncache, createPackage, createPackageWithOptions } from "@electron/asar";

import { builtinCrawlerPlugins } from "../crawler-platform/builtin-plugins";
import { parseCrawlerPluginManifest } from "../crawler-platform/sdk/manifest";
import { createCrawlerPluginArtifact } from "../crawler-platform/host/plugin-package";
import { verifyDesktopPackage } from "../scripts/performance/c6-desktop-package-smoke";

const repository = resolve(import.meta.dirname, "..");
const licenses = ["LICENSE", "LICENSE.md", "LICENSES/GPL-3.0-only.txt", "LICENSES/AGPL-3.0-only.txt"];
let root: string;
let resources: string;
let app: string;
let plugins: string;
let version: string;
const json = (data: unknown) => JSON.stringify(data, null, 2) + "\n";

async function write(rootPath: string, path: string, content: string | Uint8Array) {
    const full = join(rootPath, path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, content);
}

async function writeAppManifest(changes: Record<string, unknown> = {}) {
    await write(
        app,
        "package.json",
        json({
            name: "latestnews-desktop",
            version,
            license: "GPL-3.0-only",
            main: "main/main.cjs",
            dependencies: {},
            ...changes,
        })
    );
}

async function pack(unpack?: string) {
    const archive = join(resources, "app.asar");
    uncache(archive);
    await rm(archive, { force: true });
    await rm(archive + ".unpacked", { recursive: true, force: true });
    if (unpack) await createPackageWithOptions(app, archive, { unpack });
    else await createPackage(app, archive);
}

async function writePlugin(index: number, changes: Record<string, unknown> = {}) {
    const plugin = builtinCrawlerPlugins[index];
    const manifest = parseCrawlerPluginManifest({
        ...JSON.parse(
            await readFile(
                join(repository, "crawler-platform/plugins", plugin.sourceDirectory, "manifest.json"),
                "utf8"
            )
        ),
        entry: "plugin.mjs",
        ...changes,
    });
    const manifestText = json(manifest);
    // Synthetic inert content. This tests package metadata and byte integrity, not source compilation.
    const pluginBytes = Buffer.from("export default {};\n");
    const path = join(plugins, plugin.id);
    await write(path, "manifest.json", manifestText);
    await write(path, "plugin.mjs", pluginBytes);
    await write(path, "artifact.json", json(createCrawlerPluginArtifact(manifest, manifestText, pluginBytes)));
}

beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "latestnews-c6-package-"));
    resources = join(root, "resources");
    app = join(root, "app");
    plugins = join(resources, "crawler-platform/builtin-plugins");
    version = JSON.parse(await readFile(join(repository, "package.json"), "utf8")).version;
    await writeAppManifest();
    for (const entry of ["main/main.cjs", "preload/preload.cjs", "renderer/index.html", "README.txt"])
        await write(app, entry, "synthetic fixture");
    for (const entry of licenses) await write(app, entry, await readFile(join(repository, entry)));
    const worker = "crawler-platform/runtime/worker-entry.mjs";
    await write(resources, worker, await readFile(join(repository, worker)));
    for (const icon of ["icon.png", "icon.ico"]) await write(resources, icon, "synthetic fixture");
    for (let i = 0; i < builtinCrawlerPlugins.length; i++) await writePlugin(i);
    await pack();
});

afterEach(async () => {
    uncache(join(resources, "app.asar"));
    await rm(root, { recursive: true, force: true });
});

describe("C6 extracted desktop package acceptance", () => {
    it("admits the current archive contract and exactly the five valid builtin bundles", async () => {
        const result = await verifyDesktopPackage(resources);
        expect(result).toMatchObject({
            status: "pass",
            version,
            appAsarSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
            appAsarBytes: expect.any(Number),
            workerSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
        });
        expect(result.plugins.map((plugin) => plugin.id)).toEqual(builtinCrawlerPlugins.map((plugin) => plugin.id));
    });

    it("rejects wrong app versions and unexpected runtime dependencies, even after the archive header was cached", async () => {
        await verifyDesktopPackage(resources);
        for (const changes of [{ version: "0.0.0" }, { dependencies: { zod: "1.0.0" } }]) {
            await writeAppManifest(changes);
            await pack();
            await expect(verifyDesktopPackage(resources)).rejects.toThrow("Desktop package identity");
        }
    });

    it("rejects missing or unpacked required archive entries", async () => {
        await pack("**/main.cjs");
        await expect(verifyDesktopPackage(resources)).rejects.toThrow("nonempty packed file");
        await rm(join(app, "preload/preload.cjs"));
        await pack();
        await expect(verifyDesktopPackage(resources)).rejects.toThrow();
    });

    it("rejects unexpected bundled dependencies and duplicate inside-ASAR plugin resources", async () => {
        await write(app, "node_modules/unexpected/index.js", "synthetic");
        await pack();
        await expect(verifyDesktopPackage(resources)).rejects.toThrow("unexpectedly contains node_modules");
        await rm(join(app, "node_modules"), { recursive: true });
        await write(app, "crawler-platform/builtin-plugins/stale/plugin.mjs", "synthetic");
        await pack();
        await expect(verifyDesktopPackage(resources)).rejects.toThrow("outside app.asar");
    });

    it("rejects changed license content and worker bytes", async () => {
        await write(app, "LICENSE.md", "changed");
        await pack();
        await expect(verifyDesktopPackage(resources)).rejects.toThrow("Packaged license differs");
        await write(app, "LICENSE.md", await readFile(join(repository, "LICENSE.md")));
        await pack();
        await write(resources, "crawler-platform/runtime/worker-entry.mjs", "changed");
        await expect(verifyDesktopPackage(resources)).rejects.toThrow("Packaged crawler worker differs");
    });

    it("rejects both missing current plugins and extra retired plugins", async () => {
        await rm(join(plugins, builtinCrawlerPlugins[0].id), { recursive: true });
        await expect(verifyDesktopPackage(resources)).rejects.toThrow("builtin crawler set");
        await writePlugin(0);
        await mkdir(join(plugins, "org.latestnews.freebuf"));
        await expect(verifyDesktopPackage(resources)).rejects.toThrow("builtin crawler set");
    });

    it("rejects modified plugin bytes even when the manifest still matches", async () => {
        await write(join(plugins, builtinCrawlerPlugins[0].id), "plugin.mjs", "changed");
        await expect(verifyDesktopPackage(resources)).rejects.toThrow("SHA-256");
    });

    it("rejects a self-consistent plugin artifact with a stale version or widened permissions", async () => {
        for (const changes of [
            { version: "9.9.9" },
            { permissions: { network: [{ origin: "https://example.test", methods: ["GET"] }] } },
        ]) {
            await writePlugin(0, changes);
            await expect(verifyDesktopPackage(resources)).rejects.toThrow("Packaged plugin manifest differs");
        }
    });
});
