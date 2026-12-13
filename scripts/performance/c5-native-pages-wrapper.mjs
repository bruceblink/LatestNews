// Only the isolated acceptance builder imports this module. Never imported by the application.
const paths = new Map([
    ["/api/v1/health/deployment", "GET"],
    ["/api/v1/articles/search", "GET"],
    ["/api/v1/articles/maintenance", "POST"],
    ["/__c5/proof", "GET"],
]);
const modes = new Set(["initialize", "managed", "missing-binding"]);
const namePattern = /^latestnews-c5-native-\d{8}(?:-[a-z0-9-]+)?$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digestPattern = /^[0-9a-f]{64}$/;

export function validateNativePagesTarget(config, target, output = false) {
    if (
        !target ||
        !namePattern.test(target.projectName) ||
        !uuidPattern.test(target.databaseId) ||
        !digestPattern.test(target.gateSha256) ||
        !/^[0-9a-f]{40}$/.test(target.sourceCommit) ||
        typeof target.branch !== "string" ||
        !target.branch.startsWith("test/c5-native-deploy-") ||
        !Array.isArray(target.productionDatabaseIds) ||
        !target.productionDatabaseIds.length ||
        target.productionDatabaseIds.some(
            (id) => !uuidPattern.test(id) || id.toLowerCase() === target.databaseId.toLowerCase()
        ) ||
        config.name !== target.projectName ||
        config.pages_build_output_dir !== (output ? ".." : "dist") ||
        config.d1_databases?.length !== 1 ||
        config.d1_databases[0].binding !== "LATESTNEWS_DB" ||
        config.d1_databases[0].database_name !== target.projectName ||
        config.d1_databases[0].database_id !== target.databaseId ||
        config.d1_databases[0].preview_database_id !== undefined ||
        config.env !== undefined
    )
        throw new Error("C5 native Pages requires an isolated deployment configuration.");
    return target;
}

function response(status, data) {
    return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function sha256(value) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Authenticated, read/maintenance-only wrapper around the exact built application.
 * The DB guard is checked with the native binding before any app request is delegated.
 * Even a misconfigured deployment cannot initialize an unmarked database.
 * @returns {{fetch(request: Request, env: object, ctx: object): Promise<Response>}} */
export function createNativePagesWorker(app, target) {
    return {
        async fetch(request, env, ctx) {
            const url = new URL(request.url);
            if (paths.get(url.pathname) !== request.method) return response(404, { error: "not found" });
            const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("authorization") ?? "")?.[1];
            if (!token || (await sha256(token)) !== target.gateSha256) return response(404, { error: "not found" });
            const mode = request.headers.get("x-c5-mode") ?? "managed";
            if (!modes.has(mode)) return response(400, { error: "invalid mode" });
            let marker;
            try {
                marker = await env.LATESTNEWS_DB.prepare(
                    "SELECT fixture,database_id FROM c5_validation_guard WHERE id=1"
                ).first();
            } catch {
                return response(503, { error: "isolated binding guard unavailable" });
            }
            if (marker?.fixture !== target.projectName || marker?.database_id !== target.databaseId)
                return response(503, { error: "isolated binding guard mismatch" });

            if (url.pathname === "/__c5/proof") {
                return response(200, {
                    scope: "isolated-native-pages",
                    projectName: target.projectName,
                    databaseId: target.databaseId,
                    sourceCommit: target.sourceCommit,
                    artifactSha256: target.artifactSha256,
                });
            }
            const isolatedEnv = {
                ...env,
                ENABLE_CACHE: "true",
                INIT_TABLE: mode === "initialize" ? "true" : "false",
                LATESTNEWS_REFRESH_TOKEN: token,
            };
            if (mode === "missing-binding") delete isolatedEnv.LATESTNEWS_DB;
            const result = await app.fetch(request, isolatedEnv, ctx);
            const headers = new Headers(result.headers);
            headers.set("Cache-Control", "no-store");
            headers.set("X-C5-Artifact-SHA256", target.artifactSha256);
            return new Response(result.body, { status: result.status, statusText: result.statusText, headers });
        },
    };
}
