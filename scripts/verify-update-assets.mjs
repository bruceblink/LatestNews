import { parse } from "yaml";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createReadStream } from "node:fs";
import { join, resolve, basename } from "node:path";
import { stat, readdir, readFile, writeFile } from "node:fs/promises";

async function hash(path, algorithm, encoding) {
  const digest = createHash(algorithm);
  for await (const chunk of createReadStream(path)) {
    digest.update(chunk);
  }
  return digest.digest(encoding);
}

async function listFiles(root) {
  const files = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      files.push(...await listFiles(path));
    }
    else {
      files.push(path);
    }
  }
  return files;
}

// Keep each updater channel bound to the platform/architecture of its files.
const targets = {
  "latest.yml": /^Windows-(?:x64|arm64)\.exe$/,
  "latest-mac.yml": /^macOS-(?:x64|arm64)\.(?:zip|dmg)$/,
  "latest-linux.yml": /^Linux-(?:x64|x86_64|amd64)\.(?:AppImage|deb)$/,
  "latest-linux-arm64.yml": /^Linux-arm64\.(?:AppImage|deb)$/,
};

/** Validate the actual assets before a Release advertises them as downloadable updates. */
export async function verifyUpdateAssets(root, { version, expectedMetadata = Object.keys(targets) }) {
  const paths = await listFiles(root);
  const byName = new Map();
  for (const path of paths) {
    const name = basename(path);
    if (byName.has(name)) {
      throw new Error(`Duplicate release asset: ${name}`);
    }
    byName.set(name, path);
  }
  for (const name of expectedMetadata) {
    const path = byName.get(name);
    if (!path) {
      throw new Error(`Missing update metadata: ${name}`);
    }
    const target = targets[name];
    if (!target) throw new Error(`Unknown update metadata target: ${name}`);
    const prefix = `LatestNews-${version}-`;
    const matchesTarget = (url) => url.startsWith(prefix) && target.test(url.slice(prefix.length));
    const info = parse(await readFile(path, "utf8"));
    if (!info || info.version !== version || !Array.isArray(info.files) || info.files.length === 0) {
      throw new Error(`Invalid version or files in ${name}`);
    }
    const seen = new Set();
    for (const file of info.files) {
      if (!file || typeof file.url !== "string" || basename(file.url) !== file.url || !byName.has(file.url)) {
        throw new Error(`Missing or unsafe update file in ${name}`);
      }
      if (!matchesTarget(file.url)) {
        throw new Error(`Update target or architecture mismatch in ${name}: ${file.url}`);
      }
      if (seen.has(file.url)) throw new Error(`Duplicate update file in ${name}: ${file.url}`);
      seen.add(file.url);
      const asset = byName.get(file.url);
      if ((await stat(asset)).size !== file.size || await hash(asset, "sha512", "base64") !== file.sha512) {
        throw new Error(`Update file size or SHA-512 mismatch: ${file.url}`);
      }
      if (/\.(exe|zip|dmg)$/.test(file.url) && !byName.has(`${file.url}.blockmap`)) {
        throw new Error(`Missing differential block map: ${file.url}`);
      }
    }
    // The legacy path/sha512 fields must describe the same asset as files[0].
    // In a shared x64/ARM64 channel the builder keeps x64 as that fallback.
    const first = info.files[0];
    if (info.path !== first.url || info.sha512 !== first.sha512) {
      throw new Error(`Invalid legacy fallback in ${name}`);
    }
    if ((name === "latest.yml" || name === "latest-mac.yml") &&
        info.files.some(file => file.url.includes("-x64.")) && !first.url.includes("-x64.")) {
      throw new Error(`Expected x64 legacy fallback in ${name}`);
    }
    // All available installers for this channel must be advertised. The
    // immutable-release guard separately checks the complete release inventory.
    for (const assetName of byName.keys()) {
      if (matchesTarget(assetName) && !seen.has(assetName)) {
        throw new Error(`Missing update file in ${name}: ${assetName}`);
      }
    }
  }
  const checksumPaths = paths.filter(path => /\.(exe|dmg|zip|AppImage|deb|blockmap|yml)$/.test(path)).sort();
  const lines = [];
  for (const path of checksumPaths) {
    lines.push(`${await hash(path, "sha256", "hex")}  ${basename(path)}`);
  }
  await writeFile(join(root, "SHA256SUMS.txt"), `${lines.join("\n")}\n`, "utf8");
  return checksumPaths.length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const count = await verifyUpdateAssets(resolve(process.argv[2] ?? "desktop"), { version });
  console.info(`Verified update metadata and ${count} release assets.`);
}
