import { it, vi, expect, describe } from "vitest";

import { JUEJIN_RANK_URL } from "../crawler-platform/sdk/juejin-source";
import { securityRssSources } from "../crawler-platform/sdk/security-rss";
import { runC5LiveSourcePilot } from "../scripts/performance/c5-live-source-pilot";

import type { myFetchRaw } from "../server/utils/fetch";

const now = Date.parse("2026-12-13T00:00:00Z");
const pub = "2026-12-12T12:00:00Z";
const rss = (link: string) =>
    "<rss><channel><item><title>Fixture</title><link>" +
    link +
    "</link><pubDate>" +
    pub +
    "</pubDate></item></channel></rss>";
const rank = {
    err_no: 0,
    data: Array.from({ length: 3 }, (_, i) => ({
        content: { content_id: String(1000 + i), title: "Fixture " + i, ctime: i === 0 ? Date.parse(pub) / 1000 : 0 },
    })),
};

describe("C5 one-shot source diagnostics", () => {
    it("records rank and optional detail outcomes separately without leaking URL, response body or error details", async () => {
        const raw = vi.fn(async (url: string, _options?: Parameters<typeof myFetchRaw>[1]) => {
            if (url === securityRssSources.anquanke.url)
                return { status: 200, _data: rss("https://www.anquanke.com/post/id/123") };
            if (url === securityRssSources["4hou"].url)
                throw Object.assign(new Error("private upstream response"), { status: 503 });
            if (url === JUEJIN_RANK_URL) return { status: 200, _data: rank };
            if (url.endsWith("/1001"))
                return {
                    status: 200,
                    _data:
                        '<head><link rel="canonical" href="' +
                        url +
                        '"><meta itemprop="datePublished" content="' +
                        pub +
                        '"></head>',
                };
            throw Object.assign(new Error("private cancellation details"), { code: "CANCELLED" });
        });
        const result = await runC5LiveSourcePilot(raw as unknown as typeof myFetchRaw, () => now);
        expect(result.samples).toHaveLength(3);
        expect(result.samples[0]).toMatchObject({
            sourceId: "anquanke",
            status: "success",
            itemCount: 1,
            publishedItemCount: 1,
            requests: [{ stage: "rss", httpStatus: 200 }],
        });
        expect(result.samples[1]).toMatchObject({
            sourceId: "4hou",
            status: "failed",
            itemCount: 0,
            publishedItemCount: 0,
            requests: [{ stage: "rss", httpStatus: 503, error: { code: "HTTP_FAILED" } }],
        });
        expect(result.samples[2]).toMatchObject({
            sourceId: "juejin",
            status: "success",
            itemCount: 3,
            publishedItemCount: 2,
            rank: { itemCount: 3, publishedItemCount: 1 },
        });
        expect(result.samples[2].requests).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ stage: "rank", httpStatus: 200 }),
                expect.objectContaining({ stage: "detail", httpStatus: 200 }),
                expect.objectContaining({
                    stage: "detail",
                    error: { code: "CANCELLED", message: "Source collection cancelled." },
                }),
            ])
        );
        expect(raw).toHaveBeenCalledTimes(5);
        for (const call of raw.mock.calls) {
            expect(call[1]).toMatchObject({ retry: 0, redirect: "error" });
        }
        const output = JSON.stringify(result);
        expect(output).not.toContain("private");
        expect(output).not.toContain("https://");
        expect(output).not.toContain("Fixture");
    });
});
