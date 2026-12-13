import { it, vi, expect, describe } from "vitest";

import { runC5D1SqlProbe } from "../scripts/performance/c5-d1-sql-probe.mjs";

const accountId = "a".repeat(32);
const databaseId = "11111111-1111-4111-8111-111111111111";
const productionId = "22222222-2222-4222-8222-222222222222";
const databaseName = "latestnews-c5-validation-20261213";
const target = { accountId, databaseId, databaseName, productionDatabaseIds: [productionId] };

describe("C5 isolated D1 SQL probe admission", () => {
    it("rejects production and unrecognized test names before any request", async () => {
        const request = vi.fn();
        await expect(runC5D1SqlProbe({ ...target, databaseId: productionId, request })).rejects.toThrow(
            "dedicated target"
        );
        await expect(runC5D1SqlProbe({ ...target, databaseName: "latestnews", request })).rejects.toThrow(
            "dedicated target"
        );
        await expect(runC5D1SqlProbe({ ...target, productionDatabaseIds: [], request })).rejects.toThrow(
            "dedicated target"
        );
        expect(request).not.toHaveBeenCalled();
    });

    it("rejects a mismatched live database identity before SQL", async () => {
        const request = vi
            .fn()
            .mockResolvedValue({ success: true, result: [{ uuid: productionId, name: databaseName }] });
        await expect(runC5D1SqlProbe({ ...target, request })).rejects.toThrow("target identity mismatch");
        expect(request).toHaveBeenCalledTimes(1);
        expect(request.mock.calls[0][0]).toMatchObject({ method: "GET" });
    });

    it("rejects a nonempty application schema without a write", async () => {
        const request = vi
            .fn()
            .mockResolvedValueOnce({ success: true, result: [{ uuid: databaseId, name: databaseName }] })
            .mockResolvedValueOnce({ success: true, result: [{ success: true, results: [{ n: 1 }] }] });
        await expect(runC5D1SqlProbe({ ...target, request })).rejects.toThrow("not a fresh fixture");
        expect(request).toHaveBeenCalledTimes(2);
        expect(request.mock.calls[1][0].body.sql).toMatch(/^SELECT COUNT/);
    });
});
