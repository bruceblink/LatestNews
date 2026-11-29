import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { createHash } from "node:crypto";
import { it, expect, describe } from "vitest";
import { rm, unlink, mkdtemp, readFile, writeFile } from "node:fs/promises";

import { verifyUpdateAssets } from "../scripts/verify-update-assets.mjs";

const version = "1.2.3";
const filesByManifest = {
    "latest.yml": ["Windows-x64.exe", "Windows-arm64.exe"],
    "latest-mac.yml": ["macOS-arm64.dmg", "macOS-arm64.zip"],
    "latest-linux.yml": ["Linux-amd64.deb", "Linux-x86_64.AppImage"],
    "latest-linux-arm64.yml": ["Linux-arm64.AppImage", "Linux-arm64.deb"],
};
type FileRecord = { url: string; size: number; sha512: string };
type Manifest = { version: string; files: FileRecord[]; path: string; sha512: string };

async function fixture(action: (directory: string) => Promise<void>) {
    const directory = await mkdtemp(join(tmpdir(), "latestnews-verify-update-"));
    try {
        for (const [name, suffixes] of Object.entries(filesByManifest)) {
            const files = [];
            for (const suffix of suffixes) {
                const url = `LatestNews-${version}-${suffix}`;
                const body = Buffer.from("fixture:" + suffix);
                await writeFile(join(directory, url), body);
                if (/\.(exe|zip|dmg)$/.test(url)) await writeFile(join(directory, url + ".blockmap"), "map");
                files.push({ url, size: body.length, sha512: createHash("sha512").update(body).digest("base64") });
            }
            await writeFile(
                join(directory, name),
                stringify({ version, files, path: files[0].url, sha512: files[0].sha512 })
            );
        }
        await action(directory);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
}

async function readManifest(directory: string, name = "latest.yml"): Promise<Manifest> {
    return parse(await readFile(join(directory, name), "utf8")) as Manifest;
}
async function mutate(directory: string, name: string, change: (manifest: Manifest) => void) {
    const doc = await readManifest(directory, name);
    change(doc);
    await writeFile(join(directory, name), stringify(doc));
}

describe("published update metadata verification", () => {
    it("accepts the actual five-target naming and four-manifest structure", async () => {
        await fixture(async (directory) => {
            await expect(verifyUpdateAssets(directory, { version })).resolves.toBe(16);
        });
    });

    it("requires the Linux ARM64 manifest by default", async () => {
        await fixture(async (directory) => {
            await unlink(join(directory, "latest-linux-arm64.yml"));
            await expect(verifyUpdateAssets(directory, { version })).rejects.toThrow(
                /Missing update metadata: latest-linux-arm64.yml/
            );
        });
    });

    it("rejects a fallback path that points to a different valid architecture", async () => {
        await fixture(async (directory) => {
            await mutate(directory, "latest.yml", (doc) => {
                doc.path = doc.files[1].url;
                doc.sha512 = doc.files[1].sha512;
            });
            await expect(verifyUpdateAssets(directory, { version })).rejects.toThrow(/fallback/i);
        });
    });

    it("rejects a fallback checksum that does not match the first file", async () => {
        await fixture(async (directory) => {
            await mutate(directory, "latest.yml", (doc) => {
                doc.sha512 = doc.files[1].sha512;
            });
            await expect(verifyUpdateAssets(directory, { version })).rejects.toThrow(/fallback/i);
        });
    });

    it("rejects cross-platform manifests even when every digest is valid", async () => {
        await fixture(async (directory) => {
            const other = await readManifest(directory, "latest-linux.yml");
            await writeFile(join(directory, "latest-linux-arm64.yml"), stringify(other));
            await expect(verifyUpdateAssets(directory, { version })).rejects.toThrow(/target|architecture/i);
        });
    });

    it("rejects duplicated update files and incomplete architecture coverage", async () => {
        await fixture(async (directory) => {
            await mutate(directory, "latest.yml", (doc) => {
                doc.files.push(doc.files[0]);
            });
            await expect(verifyUpdateAssets(directory, { version })).rejects.toThrow(/duplicate/i);
            await mutate(directory, "latest.yml", (doc) => {
                doc.files = [doc.files[0]];
            });
            await expect(verifyUpdateAssets(directory, { version })).rejects.toThrow(/missing.*update|coverage/i);
        });
    });

    it("requires x64 fallback first in a multi-architecture Windows manifest", async () => {
        await fixture(async (directory) => {
            await mutate(directory, "latest.yml", (doc) => {
                doc.files.reverse();
                doc.path = doc.files[0].url;
                doc.sha512 = doc.files[0].sha512;
            });
            await expect(verifyUpdateAssets(directory, { version })).rejects.toThrow(/x64.*fallback/i);
        });
    });

    it("rejects a missing macOS DMG differential map", async () => {
        await fixture(async (directory) => {
            await unlink(join(directory, `LatestNews-${version}-macOS-arm64.dmg.blockmap`));
            await expect(verifyUpdateAssets(directory, { version })).rejects.toThrow(/Missing differential block map/);
        });
    });

    it("rejects an installer from a different version even with a matching digest", async () => {
        await fixture(async (directory) => {
            const doc = await readManifest(directory);
            const original = doc.files[0].url;
            const stale = original.replace(version, "1.2.2");
            const bytes = await readFile(join(directory, original));
            await writeFile(join(directory, stale), bytes);
            await writeFile(join(directory, stale + ".blockmap"), "map");
            doc.files[0].url = stale;
            doc.path = stale;
            await writeFile(join(directory, "latest.yml"), stringify(doc));
            await expect(verifyUpdateAssets(directory, { version })).rejects.toThrow(/target or architecture/);
        });
    });

    it("does not publish a checksum file when validation fails", async () => {
        await fixture(async (directory) => {
            await mutate(directory, "latest.yml", (doc) => {
                doc.path = "../unsafe.exe";
            });
            await expect(verifyUpdateAssets(directory, { version })).rejects.toThrow(/fallback/i);
            await expect(readFile(join(directory, "SHA256SUMS.txt"))).rejects.toMatchObject({ code: "ENOENT" });
        });
    });
});
