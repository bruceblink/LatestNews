import { resolve } from "node:path";
// Authenticated HTTP probes against one explicitly selected isolated deployment.
// SQL fixtures, bookmark restore and deployment identity must be checked
// independently through the authorized Cloudflare API; this script cannot write SQL.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

import { validateRemoteNativePagesInput, validateRemoteNativePagesProof } from "./c5-native-pages-proof.mjs";

const phase = process.argv[2];
const originInput = process.env.C5_NATIVE_ORIGIN;
const targetPath = process.env.C5_NATIVE_TARGET_FILE;
const tokenPath = process.env.C5_NATIVE_TOKEN_FILE;
if (
    !["admission", "legacy", "initialize", "maintenance", "corruption", "persistence"].includes(phase) ||
    !originInput ||
    !targetPath ||
    !tokenPath
) {
    throw new Error("Provide a C5 phase and isolated origin, target and private token file.");
}
const target = JSON.parse(await readFile(resolve(targetPath), "utf8"));
const token = (await readFile(resolve(tokenPath), "utf8")).trim();
const deploymentId = process.env.C5_NATIVE_DEPLOYMENT_ID;
const expectedArtifact = process.env.C5_NATIVE_ARTIFACT_SHA256;
const origin = validateRemoteNativePagesInput({ phase, target, originInput, token, deploymentId, expectedArtifact });
let requests = 0;
const durations = [];
let artifact;
async function request(path, { mode = "managed", method = "GET", authorized = true, expected = [200] } = {}) {
    const start = performance.now();
    const result = await fetch(origin + path, {
        method,
        redirect: "error",
        headers: {
            ...(authorized ? { authorization: "Bearer " + token } : {}),
            "x-c5-mode": mode,
        },
        signal: AbortSignal.timeout(30000),
    });
    requests += 1;
    durations.push(Math.round(performance.now() - start));
    assert.ok(expected.includes(result.status), "Unexpected HTTP " + result.status + " for " + path);
    const json = await result.json();
    if (authorized && path.startsWith("/api/v1/") && result.status !== 404) {
        assert.equal(result.headers.get("x-c5-artifact-sha256"), artifact, "Application artifact identity changed.");
        assert.equal(result.headers.get("cache-control"), "no-store");
    }
    return { status: result.status, data: json.data ?? json };
}
const proof = (await request("/__c5/proof")).data;
artifact = validateRemoteNativePagesProof(proof, target, expectedArtifact);
const health = async (mode) => (await request("/api/v1/health/deployment", { mode })).data.checks;
const search = async () => (await request("/api/v1/articles/search?q=C5NativeFixture&limit=100")).data;
const maintain = async (limit = 1) =>
    request("/api/v1/articles/maintenance?limit=" + limit, { method: "POST", expected: [200, 409] });
let evidence;
switch (phase) {
    case "admission": {
        await request("/__c5/proof", { authorized: false, expected: [404] });
        await request("/api/v1/sources/batch", { method: "POST", expected: [404] });
        await request("/api/v1/articles/maintenance", { expected: [404] });
        const checks = await health("managed");
        assert.equal(checks.cache.status, "unavailable");
        assert.equal(checks.articleIndex.status, "unavailable");
        evidence = { unauthorized: 404, forbiddenRoute: 404, wrongMethod: 404, emptyManaged: checks };
        break;
    }
    case "legacy": {
        const managed = await health("managed");
        const automatic = await health("initialize");
        for (const checks of [managed, automatic]) {
            assert.equal(checks.cache.status, "ok");
            assert.notEqual(checks.articleIndex.status, "ok");
        }
        await request("/api/v1/articles/maintenance?limit=1", { method: "POST", mode: "initialize", expected: [503] });
        evidence = { managed, automatic, maintenance: 503 };
        break;
    }
    case "initialize": {
        const checks = await health("initialize");
        assert.equal(checks.cache.status, "ok");
        const managed = await health("managed");
        assert.equal(managed.cache.status, "ok");
        const missing = await health("missing-binding");
        assert.equal(missing.cache.status, "unavailable");
        assert.equal(missing.articleIndex.status, "unavailable");
        await request("/api/v1/articles/maintenance?limit=1", {
            mode: "missing-binding",
            method: "POST",
            expected: [503],
        });
        assert.equal((await health("managed")).cache.status, "ok");
        evidence = { initialized: checks, managed, missingBinding: missing, maintenanceWithoutBinding: 503 };
        break;
    }
    case "maintenance":
    case "corruption": {
        const before = await health("managed");
        if (phase === "maintenance") assert.ok(before.articleIndex.pendingIngest > 0);
        const initialSearch = phase === "corruption" ? await search() : undefined;
        if (initialSearch) assert.equal(initialSearch.searchMode, "like");
        const first = await Promise.all([maintain(), maintain()]);
        const passes = first.map((x) => ({
            http: x.status,
            status: x.data.status,
            attempted: x.data.attempted,
            completed: x.data.completed,
            advanced: x.data.advanced,
        }));
        let final;
        for (let i = 0; i < 20; i++) {
            const current = await health("managed");
            if (
                current.articleIndex.status === "ok" &&
                current.articleIndex.pendingIngest === 0 &&
                current.articleIndex.pendingFts === 0 &&
                current.articleIndex.untrackedCache === 0
            ) {
                final = current;
                break;
            }
            const next = await maintain(2);
            passes.push({
                http: next.status,
                status: next.data.status,
                attempted: next.data.attempted,
                completed: next.data.completed,
                advanced: next.data.advanced,
            });
            if (next.status === 409) await delay(250);
        }
        assert.ok(final, "Bounded maintenance did not converge.");
        const indexed = await search();
        assert.equal(indexed.searchMode, "fts");
        assert.equal(indexed.items.length, 40);
        assert.equal(new Set(indexed.items.map((x) => x.canonicalUrl)).size, 40);
        evidence = {
            before,
            initialSearchMode: initialSearch?.searchMode,
            passes,
            final,
            searchMode: indexed.searchMode,
            articles: indexed.items.length,
        };
        break;
    }
    case "persistence": {
        const checks = await health("managed");
        assert.equal(checks.cache.status, "ok");
        assert.equal(checks.articleIndex.status, "ok");
        assert.equal(checks.articleIndex.pendingIngest, 0);
        assert.equal(checks.articleIndex.pendingFts, 0);
        assert.equal(checks.articleIndex.untrackedCache, 0);
        const indexed = await search();
        assert.equal(indexed.searchMode, "fts");
        assert.equal(indexed.items.length, 40);
        assert.equal(new Set(indexed.items.map((x) => x.canonicalUrl)).size, 40);
        evidence = { checks, searchMode: indexed.searchMode, articles: indexed.items.length };
        break;
    }
    default:
        throw new Error("Unsupported C5 phase.");
}
console.log(
    JSON.stringify({
        phase,
        scope: "native remote Pages deployment",
        deploymentOrigin: origin,
        deploymentId,
        artifact,
        requests,
        durationsMs: durations,
        evidence,
    })
);
