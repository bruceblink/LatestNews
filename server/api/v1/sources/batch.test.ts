import { createApp } from "h3";
import { it, vi, expect, describe, beforeEach } from "vitest";

import batchHandler from "./batch.post";

const { hasSourceBatchSelector, resolveSourceBatchPayload } = vi.hoisted(() => ({
    hasSourceBatchSelector: vi.fn(() => true),
    resolveSourceBatchPayload: vi.fn(async () => ({
        data: [],
        meta: {
            generatedAt: Date.now(),
            requestedSourceCount: 0,
            resolvedSourceCount: 0,
            partial: false,
            omittedSourceIds: [],
            itemCount: 0,
            unfilteredItemCount: 0,
            filters: { sourceIds: [], columns: [], types: [] },
        },
        errors: [],
    })),
}));

vi.mock("../../../utils/resolve-source-batch", () => ({ hasSourceBatchSelector, resolveSourceBatchPayload }));

const app = createApp();
app.post("/api/v1/sources/batch", batchHandler);

describe("source batch API boundaries", () => {
    beforeEach(() => {
        hasSourceBatchSelector.mockReturnValue(true);
        resolveSourceBatchPayload.mockClear();
    });

    it("rejects oversized selector arrays before source collection", async () => {
        const response = await app.request("/api/v1/sources/batch", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ source: Array.from({ length: 101 }, (_, index) => `source-${index}`) }),
        });

        expect(response.status).toBe(400);
        expect(resolveSourceBatchPayload).not.toHaveBeenCalled();
    });

    it("rejects request bodies larger than the public API budget", async () => {
        const response = await app.request("/api/v1/sources/batch", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ source: ["weibo"], ignored: "x".repeat(600_000) }),
        });

        expect(response.status).toBe(413);
        expect(resolveSourceBatchPayload).not.toHaveBeenCalled();
    });

    it("rejects invalid time and item-limit values", async () => {
        for (const body of [
            { source: ["weibo"], since: "invalid" },
            { source: ["weibo"], limit: "invalid" },
            { source: ["weibo"], limit: "1.5" },
            { source: ["weibo"], since: "x".repeat(129) },
        ]) {
            const response = await app.request("/api/v1/sources/batch", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(body),
            });

            expect(response.status).toBe(400);
        }
        expect(resolveSourceBatchPayload).not.toHaveBeenCalled();
    });
});
