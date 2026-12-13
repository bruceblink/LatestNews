import { createHash } from "node:crypto";
import { it, vi, expect, describe } from "vitest";

import { createNativePagesWorker, validateNativePagesTarget } from "../scripts/performance/c5-native-pages-wrapper.mjs";

const token = "a".repeat(64);
const target = {
    projectName: "latestnews-c5-native-20261213",
    databaseId: "11111111-1111-4111-8111-111111111111",
    productionDatabaseIds: ["22222222-2222-4222-8222-222222222222"],
    sourceCommit: "b".repeat(40),
    branch: "test/c5-native-deploy-20261213",
    gateSha256: createHash("sha256").update(token).digest("hex"),
    artifactSha256: "c".repeat(64),
};
const config = {
    name: target.projectName,
    pages_build_output_dir: "dist",
    d1_databases: [{ binding: "LATESTNEWS_DB", database_name: target.projectName, database_id: target.databaseId }],
};
const req = (path = "/api/v1/health/deployment", mode = "managed", auth = token, method = "GET") =>
    new Request("https://fixture.invalid" + path, {
        method,
        headers: { authorization: "Bearer " + auth, "x-c5-mode": mode },
    });

function fixture(marker = { fixture: target.projectName, database_id: target.databaseId }) {
    const first = vi.fn().mockResolvedValue(marker);
    const prepare = vi.fn().mockReturnValue({ first });
    const app = { fetch: vi.fn().mockResolvedValue(new Response("app")) };
    const db = { prepare };
    return { worker: createNativePagesWorker(app, target), app, db, prepare, first };
}

describe("C5 native Pages isolation gate", () => {
    it("validates dedicated configuration and rejects production or alternate bindings", () => {
        expect(validateNativePagesTarget(config, target)).toBe(target);
        expect(() => validateNativePagesTarget({ ...config, name: "latestnews" }, target)).toThrow();
        expect(() =>
            validateNativePagesTarget(config, { ...target, productionDatabaseIds: [target.databaseId] })
        ).toThrow();
        expect(() =>
            validateNativePagesTarget(
                { ...config, d1_databases: [...config.d1_databases, ...config.d1_databases] },
                target
            )
        ).toThrow();
        expect(() => validateNativePagesTarget({ ...config, env: {} }, target)).toThrow();
    });

    it("rejects unauthenticated, unlisted and wrong-method requests before touching D1", async () => {
        const { worker, app, db, prepare } = fixture();
        const env = { LATESTNEWS_DB: db };
        for (const request of [
            req(undefined, undefined, "b".repeat(64)),
            req("/"),
            req("/api/v1/sources/batch", "managed", token, "POST"),
            req("/api/v1/articles/maintenance"),
        ]) {
            expect((await worker.fetch(request, env, {})).status).toBe(404);
        }
        expect(prepare).not.toHaveBeenCalled();
        expect(app.fetch).not.toHaveBeenCalled();
    });

    it("fails closed on missing, unreadable or mismatched native binding marker", async () => {
        const { worker, app, db, first } = fixture({ fixture: "wrong", database_id: target.databaseId });
        expect((await worker.fetch(req(), { LATESTNEWS_DB: db }, {})).status).toBe(503);
        first.mockRejectedValueOnce(new Error("D1 inaccessible"));
        expect((await worker.fetch(req(), { LATESTNEWS_DB: db }, {})).status).toBe(503);
        expect((await worker.fetch(req(), {}, {})).status).toBe(503);
        expect(app.fetch).not.toHaveBeenCalled();
    });

    it("passes native D1 binding through, controls INIT_TABLE, and simulates missing binding only after admission", async () => {
        const { worker, app, db } = fixture();
        const env = { LATESTNEWS_DB: db, INIT_TABLE: "other" };
        const res = await worker.fetch(req(undefined, "initialize"), env, {});
        expect(res.headers.get("x-c5-artifact-sha256")).toBe(target.artifactSha256);
        expect(app.fetch.mock.calls[0][1]).toMatchObject({
            LATESTNEWS_DB: db,
            INIT_TABLE: "true",
            ENABLE_CACHE: "true",
        });
        expect(app.fetch.mock.calls[0][1].LATESTNEWS_DB).toBe(db);
        await worker.fetch(req(undefined, "managed"), env, {});
        expect(app.fetch.mock.calls[1][1].INIT_TABLE).toBe("false");
        await worker.fetch(req(undefined, "missing-binding"), env, {});
        expect(app.fetch.mock.calls[2][1]).not.toHaveProperty("LATESTNEWS_DB");
        expect(env.LATESTNEWS_DB).toBe(db);
        expect(env.INIT_TABLE).toBe("other");
    });
});
