import { tmpdir } from "node:os";
// Local smoke of the same gated Pages build, with a synthetic local D1 marker.
// This does not establish remote binding acceptance.
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { rm, mkdtemp, readFile } from "node:fs/promises";

import { loadIsolatedMiniflare } from "./isolated-miniflare.mjs";

const targetFile = process.env.C5_NATIVE_TARGET_FILE;
const tokenFile = process.env.C5_NATIVE_TOKEN_FILE;
if (!targetFile || !tokenFile) throw new Error("Provide the isolated target and private gate token files.");
const target = JSON.parse(await readFile(resolve(targetFile), "utf8"));
const token = (await readFile(resolve(tokenFile), "utf8")).trim();
const dir = await mkdtemp(join(tmpdir(), "ln-c5-native-local-"));
const Miniflare = loadIsolatedMiniflare();
const worker = resolve("dist/_worker.js");
const mf = new Miniflare({
    modules: ["index.js", "application.js", "c5-wrapper.js"].map((path) => ({
        type: "ESModule",
        path: join(worker, path),
    })),
    modulesRoot: worker,
    compatibilityDate: "2026-11-23",
    compatibilityFlags: ["nodejs_compat", "handle_cross_request_promise_resolution"],
    d1Databases: { LATESTNEWS_DB: "isolated-native-test" },
    d1Persist: dir,
    outboundService: { external: { address: "127.0.0.1:1" } },
});
try {
    const db = await mf.getD1Database("LATESTNEWS_DB");
    const req = async (path, mode = "managed", method = "GET", auth = token) => {
        const r = await mf.dispatchFetch("http://localhost" + path, {
            method,
            headers: { authorization: "Bearer " + auth, "x-c5-mode": mode },
        });
        return { status: r.status, body: await r.json(), hash: r.headers.get("x-c5-artifact-sha256") };
    };
    assert.equal((await req("/__c5/proof", "managed", "GET", "b".repeat(64))).status, 404);
    assert.equal((await req("/api/v1/health/deployment", "initialize")).status, 503);
    await db
        .prepare(
            "CREATE TABLE c5_validation_guard(id INTEGER PRIMARY KEY CHECK(id=1),fixture TEXT NOT NULL,database_id TEXT NOT NULL)"
        )
        .run();
    await db.prepare("INSERT INTO c5_validation_guard VALUES(1,?,?)").bind(target.projectName, target.databaseId).run();
    const proof = await req("/__c5/proof");
    assert.equal(proof.status, 200);
    assert.equal(proof.body.databaseId, target.databaseId);
    const managed = await req("/api/v1/health/deployment");
    assert.equal(managed.body.data.checks.cache.status, "unavailable");
    assert.equal(await db.prepare("SELECT name FROM sqlite_master WHERE name='cache'").first(), null);
    const initialized = await req("/api/v1/health/deployment", "initialize");
    assert.equal(initialized.body.data.checks.cache.status, "ok");
    const missing = await req("/api/v1/health/deployment", "missing-binding");
    assert.equal(missing.body.data.checks.cache.status, "unavailable");
    assert.equal((await req("/api/v1/articles/maintenance?limit=1", "missing-binding", "POST")).status, 503);
    assert.equal((await req("/api/v1/health/deployment")).body.data.checks.cache.status, "ok");
    console.log(
        JSON.stringify({
            status: "pass",
            checks: 7,
            scope: "local Miniflare actual wrapped Pages artifact",
            artifact: proof.body.artifactSha256,
        })
    );
} finally {
    await mf.dispose();
    await rm(dir, { recursive: true, force: true });
}
