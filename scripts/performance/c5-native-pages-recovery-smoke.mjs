// Actual gated Pages artifact with local D1 only. No Cloudflare API, production
// database, real upstream or remote Time Travel operation is used here.
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { cp, rm, mkdtemp, readFile } from "node:fs/promises";

import { loadIsolatedMiniflare } from "./isolated-miniflare.mjs";
import { loadNativePagesBuildTarget } from "./c5-native-pages-build-input.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const target = await loadNativePagesBuildTarget(root);
const tokenFile = process.env.C5_NATIVE_TOKEN_FILE;
if (!tokenFile?.trim()) throw new Error("Provide the private C5_NATIVE_TOKEN_FILE.");
const token = (await readFile(resolve(root, tokenFile), "utf8")).trim();
const hash = (value) => createHash("sha256").update(value).digest("hex");
if (!/^[a-f0-9]{64}$/.test(token) || hash(token) !== target.gateSha256) {
    throw new Error("Private gate token does not match the target digest.");
}
const worker = join(root, "dist/_worker.js");
const artifact = hash(await readFile(join(worker, "application.js")));
const config = JSON.parse(await readFile(join(root, "wrangler.json"), "utf8"));
const Miniflare = loadIsolatedMiniflare();
const directory = await mkdtemp(join(tmpdir(), "ln-c5-native-recovery-"));
const active = join(directory, "active");
const backup = join(directory, "backup");
const restored = join(directory, "restored");
const sources = ["hackernews", "weibo", "v2ex", "ithome"];
const query = "/api/v1/articles/search?q=C5NativeRecoveryFixture&limit=100";
const observedAt = Date.now() - 1000;
const metrics = { requests: 0, maintenance: 0, busy: 0, maxRequestMs: 0 };
const checkpoints = [];
let mf;

function mark(name, evidence) {
    checkpoints.push({ name, ...evidence });
    console.log("PASS", name, JSON.stringify(evidence));
}

async function close() {
    if (!mf) return;
    await mf.dispose();
    mf = undefined;
}

async function open(path) {
    assert.equal(mf, undefined, "Close the current runtime before reopening a database.");
    mf = new Miniflare({
        modules: ["index.js", "application.js", "c5-wrapper.js"].map((name) => ({
            type: "ESModule",
            path: join(worker, name),
        })),
        modulesRoot: worker,
        compatibilityDate: config.compatibility_date,
        compatibilityFlags: config.compatibility_flags,
        d1Databases: { LATESTNEWS_DB: "c5-native-recovery-local" },
        d1Persist: path,
        outboundService: { external: { address: "127.0.0.1:1" } },
    });
    return mf.getD1Database("LATESTNEWS_DB");
}

async function request(path, { mode = "managed", method = "GET", status = [200] } = {}) {
    const start = performance.now();
    const response = await mf.dispatchFetch("http://localhost" + path, {
        method,
        headers: { authorization: "Bearer " + token, "x-c5-mode": mode },
        signal: AbortSignal.timeout(30_000),
    });
    metrics.requests++;
    metrics.maxRequestMs = Math.max(metrics.maxRequestMs, Math.round(performance.now() - start));
    assert.ok(status.includes(response.status), "Unexpected HTTP " + response.status + " on " + path);
    assert.equal(response.headers.get("cache-control"), "no-store");
    if (path.startsWith("/api/")) assert.equal(response.headers.get("x-c5-artifact-sha256"), artifact);
    const body = await response.json();
    return { status: response.status, data: body.data ?? body };
}

async function verifyProof() {
    const { data } = await request("/__c5/proof");
    assert.deepEqual(data, {
        scope: "isolated-native-pages",
        projectName: target.projectName,
        databaseId: target.databaseId,
        sourceCommit: target.sourceCommit,
        artifactSha256: artifact,
    });
}

async function health(mode = "managed") {
    return (await request("/api/v1/health/deployment", { mode })).data.checks;
}

async function maintenance() {
    const result = await request("/api/v1/articles/maintenance?limit=2", { method: "POST", status: [200, 409] });
    metrics.maintenance++;
    if (result.status === 409) {
        metrics.busy++;
        assert.equal(result.data.status, "busy");
    } else {
        assert.ok(["ok", "pending"].includes(result.data.status));
        assert.equal(result.data.failed, 0);
        assert.ok(result.data.attempted <= 2);
    }
    return result;
}

async function converge() {
    for (let i = 0; i < 40; i++) {
        const checks = await health();
        const index = checks.articleIndex;
        if (
            checks.cache.status === "ok" &&
            index.status === "ok" &&
            index.pendingIngest === 0 &&
            index.pendingFts === 0 &&
            index.untrackedCache === 0
        )
            return checks;
        const pass = await maintenance();
        if (pass.status === 409) await delay(50);
    }
    throw new Error("Local recovery did not converge within 40 maintenance passes.");
}

function makeItem(source, n, mutation = false) {
    return {
        id: source + "-" + n,
        title: "C5NativeRecoveryFixture " + source + " Record " + n + (mutation ? " Mutated" : ""),
        url: "https://example.test/c5-native-recovery/" + source + "/" + n,
        pubDate: observedAt,
    };
}

async function journal(db, source, items, time, id) {
    const payload = JSON.stringify(items);
    const result = await db.batch([
        db
            .prepare(
                "INSERT INTO cache(id,updated,data) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET updated=excluded.updated,data=excluded.data"
            )
            .bind(source, time, payload),
        db
            .prepare("INSERT INTO article_ingest_pending(id,source_id,payload,observed_at) VALUES(?,?,?,?)")
            .bind(id, source, payload, time),
    ]);
    assert.ok(result.every((entry) => entry.success));
}

async function indexed() {
    const { data } = await request(query);
    assert.equal(data.status, "ok");
    return {
        mode: data.searchMode,
        items: data.items
            .map((item) => ({
                articleKey: item.articleKey,
                canonicalUrl: item.canonicalUrl,
                title: item.title,
                sourceIds: [...item.sourceIds].sort(),
            }))
            .sort((a, b) => a.canonicalUrl.localeCompare(b.canonicalUrl)),
    };
}

function assertMatchesFixtures(snapshot, fixtures) {
    assert.equal(snapshot.mode, "fts");
    const expected = fixtures
        .map(({ source, item }) => ({ canonicalUrl: item.url, title: item.title, sourceIds: [source] }))
        .sort((a, b) => a.canonicalUrl.localeCompare(b.canonicalUrl));
    assert.deepEqual(
        snapshot.items.map(({ articleKey, ...item }) => item),
        expected
    );
    assert.equal(new Set(snapshot.items.map((item) => item.articleKey)).size, fixtures.length);
}

try {
    let db = await open(active);
    // Prove that no application request can initialize a database without the marker.
    const before = await mf.dispatchFetch("http://localhost/api/v1/health/deployment", {
        headers: { authorization: "Bearer " + token, "x-c5-mode": "initialize" },
        signal: AbortSignal.timeout(30_000),
    });
    assert.equal(before.status, 503);
    assert.equal(await db.prepare("SELECT name FROM sqlite_master WHERE name='cache'").first(), null);
    await db
        .prepare(
            "CREATE TABLE c5_validation_guard(id INTEGER PRIMARY KEY CHECK(id=1),fixture TEXT NOT NULL,database_id TEXT NOT NULL)"
        )
        .run();
    await db.prepare("INSERT INTO c5_validation_guard VALUES(1,?,?)").bind(target.projectName, target.databaseId).run();
    await verifyProof();
    assert.equal((await health("initialize")).cache.status, "ok");
    const fixtures = sources.flatMap((source) =>
        Array.from({ length: 10 }, (_, n) => ({ source, item: makeItem(source, n) }))
    );
    await Promise.all(
        sources.map((source, i) =>
            journal(
                db,
                source,
                fixtures.filter((f) => f.source === source).map((f) => f.item),
                observedAt,
                "fixture-" + i
            )
        )
    );
    assert.equal((await health()).articleIndex.pendingIngest, sources.length);
    mark("guard_and_concurrent_journal", {
        sources: sources.length,
        articles: fixtures.length,
        pending: sources.length,
    });

    await close();
    db = await open(active);
    await verifyProof();
    assert.equal((await health()).articleIndex.pendingIngest, sources.length);
    await Promise.all([maintenance(), maintenance()]);
    await converge();
    const baseline = await indexed();
    assertMatchesFixtures(baseline, fixtures);
    mark("restart_and_journal_convergence", { articles: baseline.items.length, pending: 0, searchMode: baseline.mode });

    // Reopen the persisted binding without auto-initialization and check the full
    // identity/title/source projection, not just a count.
    await close();
    db = await open(active);
    await verifyProof();
    assert.deepEqual(await indexed(), baseline);
    mark("authenticated_restart_persistence", { articles: baseline.items.length, exactProjection: true });

    const damaged = await db.batch([
        db.prepare("DELETE FROM article_search WHERE article_key=?").bind(baseline.items[0].articleKey),
        db.prepare("UPDATE article_fts_audit SET valid=0"),
    ]);
    assert.ok(damaged.every((entry) => entry.success));
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM article_search").first()).n, baseline.items.length - 1);
    const fallback = await indexed();
    assert.equal(fallback.mode, "like");
    assert.deepEqual(fallback.items, baseline.items);
    await converge();
    assert.deepEqual(await indexed(), baseline);
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM article_search").first()).n, baseline.items.length);
    mark("fts_damage_fallback_and_repair", { fallback: fallback.mode, repaired: "fts", exactProjection: true });

    // Snapshot only after the runtime has fully disposed. Restore into a fresh
    // sibling directory; never replace an open database or an external path.
    await close();
    await cp(active, backup, { recursive: true, errorOnExist: true, force: false });
    db = await open(active);
    await verifyProof();
    const source = sources[0];
    const changed = makeItem(source, 0, true);
    const added = makeItem(source, 10, true);
    const mutatedFixtures = fixtures
        .map((f) => (f.item.url === changed.url ? { source, item: changed } : f))
        .concat({ source, item: added });
    await journal(
        db,
        source,
        mutatedFixtures.filter((f) => f.source === source).map((f) => f.item),
        observedAt + 1,
        "mutation"
    );
    await converge();
    const mutated = await indexed();
    assertMatchesFixtures(mutated, mutatedFixtures);
    assert.equal(
        mutated.items.find((item) => item.canonicalUrl === changed.url).articleKey,
        baseline.items.find((item) => item.canonicalUrl === changed.url).articleKey
    );
    assert.notDeepEqual(mutated, baseline);
    mark("post_snapshot_mutation", { articles: mutated.items.length, changedTitle: true, preservedIdentity: true });

    await close();
    await cp(backup, restored, { recursive: true, errorOnExist: true, force: false });
    await open(restored);
    await verifyProof();
    const recovered = await health();
    assert.equal(recovered.cache.status, "ok");
    assert.equal(recovered.articleIndex.status, "ok");
    assert.equal(recovered.articleIndex.pendingIngest, 0);
    assert.equal(recovered.articleIndex.pendingFts, 0);
    assert.equal(recovered.articleIndex.untrackedCache, 0);
    assert.deepEqual(await indexed(), baseline);
    await close();
    await open(active);
    await verifyProof();
    assert.deepEqual(await indexed(), mutated);
    mark("closed_snapshot_restore", {
        restoredArticles: baseline.items.length,
        liveArticles: mutated.items.length,
        exactProjection: true,
        independentCopy: true,
    });

    console.log(
        JSON.stringify({
            status: "pass",
            scope: "local Miniflare wrapped Pages recovery rehearsal; not remote D1 Time Travel",
            artifactSha256: artifact,
            sourceCommit: target.sourceCommit,
            checkpoints,
            metrics,
        })
    );
} finally {
    try {
        await close();
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
}
