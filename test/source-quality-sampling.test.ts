import { it, expect, describe } from "vitest";

import { getSourceQualityWatchlistEntry } from "../shared/source-quality-watchlist";
import { sampleSourceQuality, normalizeSourceQualitySampleOrigin } from "../shared/source-quality-sampling";

const source = getSourceQualityWatchlistEntry("anquanke");
if (!source) throw new Error("anquanke must remain in the source quality watchlist");

function payload(items: Record<string, unknown>[], status = "success") {
    const normalized = items.map((item, index) => ({
        id: String(index),
        title: "Article",
        url: "https://example.test/news/" + index,
        ...item,
    }));
    return {
        data: { id: "anquanke", status, updatedTime: 100, items: normalized },
        meta: {
            sourceId: "anquanke",
            status,
            generatedAt: 100,
            itemCount: items.length,
            unfilteredItemCount: items.length,
            limit: 30,
        },
        errors: [],
    };
}

describe("source quality sampling", () => {
    it("accepts HTTPS origins and localhost HTTP origins only", () => {
        expect(normalizeSourceQualitySampleOrigin("https://news.example.com/")).toBe("https://news.example.com");
        expect(normalizeSourceQualitySampleOrigin("http://127.0.0.1:3000/")).toBe("http://127.0.0.1:3000");
        expect(() => normalizeSourceQualitySampleOrigin("http://news.example.com")).toThrow(/HTTPS/);
        expect(() => normalizeSourceQualitySampleOrigin("https://user:pass@news.example.com")).toThrow(/credentials/);
    });

    it("records item count and freshness from a bounded source response", async () => {
        const sampledAt = Date.parse("2026-10-24T04:00:00.000Z");
        const result = await sampleSourceQuality(source, {
            origin: "http://127.0.0.1:3000",
            now: () => sampledAt,
            fetchImpl: async () =>
                new Response(
                    JSON.stringify(
                        payload([
                            { title: "Old", pubDate: sampledAt - 120_000 },
                            { title: "Newest", pubDate: new Date(sampledAt - 30_000).toISOString() },
                        ])
                    ),
                    { status: 200, headers: { "content-type": "application/json" } }
                ),
        });

        expect(result).toMatchObject({
            sampledAt,
            origin: "http://127.0.0.1:3000",
            sourceId: "anquanke",
            status: "success",
            itemCount: 2,
            publishedItemCount: 2,
            newestPublishedAt: sampledAt - 30_000,
            freshnessMs: 30_000,
            httpStatus: 200,
        });
        expect(result.durationMs).toBe(0);
    });

    it("excludes future and invalid publication times from freshness", async () => {
        const now = Date.parse("2026-11-29T00:00:00Z");
        const result = await sampleSourceQuality(source, {
            origin: "http://127.0.0.1:3000",
            now: () => now,
            fetchImpl: async () =>
                new Response(
                    JSON.stringify(
                        payload([
                            { pubDate: "2026-11-30T00:00:00Z" },
                            { pubDate: 0 },
                            { pubDate: "2026-11-28T23:00:00" },
                            { pubDate: String((now - 60000) / 1000) },
                        ])
                    )
                ),
        });
        expect(result.publishedItemCount).toBe(1);
        expect(result.itemCount).toBe(4);
        expect(result.newestPublishedAt).toBe(now - 60000);
        expect(result.freshnessMs).toBe(60000);
    });

    it("does not count normalized nonexistent publication dates as freshness evidence", async () => {
        const now = Date.parse("2026-12-16T00:00:00Z");
        const result = await sampleSourceQuality(source, {
            origin: "http://127.0.0.1:3000",
            now: () => now,
            fetchImpl: async () =>
                new Response(
                    JSON.stringify(
                        payload([
                            { pubDate: "2026-02-30T12:00:00Z" },
                            { pubDate: "2026-11-26T24:00:00Z" },
                            { pubDate: "31 Apr 2026 12:00:00 GMT" },
                            { pubDate: "2024-02-29T00:30:00+08:00" },
                        ])
                    )
                ),
        });
        expect(result).toMatchObject({
            status: "success",
            itemCount: 4,
            publishedItemCount: 1,
            newestPublishedAt: Date.UTC(2024, 1, 28, 16, 30),
        });
    });

    it("does not claim freshness when every publication time is missing or unusable", async () => {
        const now = Date.parse("2026-11-29T00:00:00Z");
        const result = await sampleSourceQuality(source, {
            origin: "http://127.0.0.1:3000",
            now: () => now,
            fetchImpl: async () =>
                new Response(JSON.stringify(payload([{}, { pubDate: -1 }, { pubDate: "2026-11-30T00:00:00Z" }]))),
        });
        expect(result.itemCount).toBe(3);
        expect(result.publishedItemCount).toBe(0);
        expect(result.newestPublishedAt).toBeUndefined();
        expect(result.freshnessMs).toBeUndefined();
    });

    it.each([
        ["missing metadata", { data: payload([{}]).data }],
        [
            "wrong source",
            {
                ...payload([{}]),
                data: { ...payload([{}]).data, id: "weibo" },
                meta: { ...payload([{}]).meta, sourceId: "weibo" },
            },
        ],
        ["wrong count", { ...payload([{}]), meta: { ...payload([{}]).meta, itemCount: 2 } }],
        ["invalid item", payload([{ id: undefined, pubDate: 100 }])],
        ["invalid URL", payload([{ url: "javascript:alert(1)" }])],
        ["oversized result", payload(Array.from({ length: 31 }, () => ({})))],
        ["empty with items", payload([{}], "empty")],
    ])("records invalid response for %s", async (_name, body) => {
        const result = await sampleSourceQuality(source, {
            origin: "http://localhost:3000",
            fetchImpl: async () => new Response(JSON.stringify(body)),
        });
        expect(result).toMatchObject({ status: "invalid-response", itemCount: 0, httpStatus: 200 });
        expect(result.freshnessMs).toBeUndefined();
        expect(result.newestPublishedAt).toBeUndefined();
        expect(result.publishedItemCount).toBeUndefined();
    });

    it("records malformed JSON without retaining the payload", async () => {
        const result = await sampleSourceQuality(source, {
            origin: "http://localhost:3000",
            fetchImpl: async () => new Response("private-invalid-payload"),
        });
        expect(result).toMatchObject({
            status: "invalid-response",
            itemCount: 0,
            httpStatus: 200,
            error: "invalid source items response",
        });
    });

    it("accepts a contract-valid empty response", async () => {
        const result = await sampleSourceQuality(source, {
            origin: "http://localhost:3000",
            fetchImpl: async () => new Response(JSON.stringify(payload([], "empty"))),
        });
        expect(result).toMatchObject({ status: "empty", itemCount: 0, publishedItemCount: 0, httpStatus: 200 });
    });

    it("counts valid publication observations rather than unique times or update times", async () => {
        const now = Date.parse("2026-12-15T00:00:00Z");
        const result = await sampleSourceQuality(source, {
            origin: "http://localhost:3000",
            now: () => now,
            fetchImpl: async () =>
                new Response(
                    JSON.stringify(
                        payload([
                            { pubDate: now - 1_000 },
                            { pubDate: now - 1_000 },
                            { pubDate: now + 1 },
                            { extra: { date: now - 1_000 } },
                        ])
                    )
                ),
        });
        expect(result).toMatchObject({ itemCount: 4, publishedItemCount: 2, newestPublishedAt: now - 1_000 });
    });

    it("records HTTP failures without retaining the response body", async () => {
        const result = await sampleSourceQuality(source, {
            origin: "http://localhost:3000",
            fetchImpl: async () => new Response("upstream failed", { status: 503 }),
        });

        expect(result).toMatchObject({
            status: "http-error",
            itemCount: 0,
            httpStatus: 503,
            error: "HTTP 503",
        });
    });

    it("returns a bounded response error when the payload exceeds the limit", async () => {
        const result = await sampleSourceQuality(source, {
            origin: "http://localhost:3000",
            maxResponseBytes: 10,
            fetchImpl: async () => new Response("01234567890", { status: 200 }),
        });

        expect(result.status).toBe("error");
        expect(result.error).toContain("exceeds 10 bytes");
    });

    it("never follows a deployment redirect", async () => {
        const result = await sampleSourceQuality(source, {
            origin: "https://12345678.latestnews-6sz.pages.dev",
            fetchImpl: async (_url, init) => {
                expect(init?.redirect).toBe("error");
                throw new TypeError("redirect rejected");
            },
        });
        expect(result).toMatchObject({ status: "error", itemCount: 0 });
    });

    it("maps an aborted request to a timeout record", async () => {
        const result = await sampleSourceQuality(source, {
            origin: "http://localhost:3000",
            timeoutMs: 1,
            fetchImpl: async (_url, init) =>
                await new Promise<Response>((_resolve, reject) => {
                    init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
                }),
        });

        expect(result).toMatchObject({ status: "error", error: "timeout after 1 ms" });
    });
});
