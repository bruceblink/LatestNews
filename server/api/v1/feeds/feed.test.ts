import { createApp } from "h3";
import { it, vi, expect, describe, beforeEach } from "vitest";

import rssHandler from "./rss.get";
import jsonHandler from "./json.get";

const { resolveSourceBatchPayload } = vi.hoisted(() => ({
    resolveSourceBatchPayload: vi.fn(async () => ({
        data: [
            {
                id: "weibo",
                name: "Weibo",
                status: "success",
                updatedTime: 1797004800000,
                items: [
                    {
                        id: "article",
                        title: "Article",
                        url: "https://example.test/article",
                    },
                ],
            },
        ],
        meta: {
            generatedAt: 1797004800000,
            requestedSourceCount: 1,
            resolvedSourceCount: 1,
            partial: false,
            omittedSourceIds: [],
        },
        errors: [],
    })),
}));

vi.mock("../../../utils/resolve-source-batch", () => ({ resolveSourceBatchPayload }));

const jsonApp = createApp();
jsonApp.get("/api/v1/feeds/json", jsonHandler);
const rssApp = createApp();
rssApp.get("/api/v1/feeds/rss", rssHandler);

describe("feed API query boundaries", () => {
    beforeEach(() => resolveSourceBatchPayload.mockClear());

    it.each([
        ["json", jsonApp],
        ["rss", rssApp],
    ] as const)("rejects invalid time and limit values for %s", async (_format, app) => {
        for (const query of ["source=weibo&since=invalid", "source=weibo&limit=1.5", "source=weibo&maxItems=0"]) {
            const response = await app.request(`/api/v1/feeds/${_format}?${query}`);
            expect(response.status).toBe(400);
        }
        expect(resolveSourceBatchPayload).not.toHaveBeenCalled();
    });

    it.each([
        ["json", jsonApp],
        ["rss", rssApp],
    ] as const)("rejects oversized selector input for %s", async (_format, app) => {
        const response = await app.request(
            `/api/v1/feeds/${_format}?source=${Array.from({ length: 101 }, () => "weibo").join("&source=")}`
        );

        expect(response.status).toBe(400);
        expect(resolveSourceBatchPayload).not.toHaveBeenCalled();
    });

    it("normalizes valid Feed filter values before source collection", async () => {
        const response = await jsonApp.request("/api/v1/feeds/json?source=weibo&since=1797004800&limit=1&latest=true");

        expect(response.status).toBe(200);
        expect(resolveSourceBatchPayload).toHaveBeenCalledWith(
            { source: "weibo", since: 1797004800000, limit: 1, latest: true },
            expect.any(Object)
        );
    });
});
