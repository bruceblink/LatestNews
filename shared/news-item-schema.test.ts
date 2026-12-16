import { it, expect, describe } from "vitest";

import {
    normalizeNewsItem,
    normalizeNewsItems,
    normalizeNewsItemUrlKey,
    normalizeNewsItemsWithQuality,
} from "./news-item-schema";

import type { NewsItem, SourceID } from "./types";

describe("news item normalization", () => {
    it("normalizes URL keys by removing tracking parameters", () => {
        expect(normalizeNewsItemUrlKey("https://m.example.com/a/1?utm_source=feed&foo=bar#comments")).toBe(
            "https://example.com/a/1?foo=bar"
        );
    });

    it("filters invalid items and deduplicates canonical URLs", () => {
        const items = normalizeNewsItems(
            [
                { id: "", title: "  Valid  ", url: "https://example.com/a?utm_source=feed" },
                { id: "duplicate", title: "Duplicate", url: "https://www.example.com/a" },
                { id: "empty-title", title: "", url: "https://example.com/b" },
                { id: "empty-url", title: "Empty URL", url: "" },
            ],
            { sourceId: "weibo" as SourceID }
        );

        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({
            id: expect.stringMatching(/^weibo:url-/),
            title: "Valid",
            url: "https://example.com/a?utm_source=feed",
        });
    });

    it("keeps valid optional fields and normalizes dates", () => {
        const item = normalizeNewsItem(
            {
                id: 100,
                title: "Title",
                url: "https://example.com/a",
                mobileUrl: " https://m.example.com/a ",
                pubDate: "2026-07-05T08:00:00.000Z",
                extra: {
                    date: "1783220000000",
                    info: "meta",
                },
            } satisfies NewsItem,
            "v2ex" as SourceID
        );

        expect(item).toMatchObject({
            id: 100,
            title: "Title",
            mobileUrl: "https://m.example.com/a",
            pubDate: Date.parse("2026-07-05T08:00:00.000Z"),
            extra: {
                date: 1_783_220_000_000,
                info: "meta",
            },
        });
    });

    it("keeps raw invalid publication strings without treating them as verified dates", () => {
        const result = normalizeNewsItemsWithQuality([
            { title: "Invalid calendar date", url: "https://example.com/bad", pubDate: "2026-02-30T10:00:00Z" },
        ]);
        expect(result.items[0].pubDate).toBe("2026-02-30T10:00:00Z");
        expect(result.quality.publishedItemCount).toBe(0);
        expect(result.quality.newestPublishedAt).toBeUndefined();
    });

    it("does not read raw items beyond the normalization budget", () => {
        const raw = Array.from({ length: 1001 }, (_, i) => ({
            id: i,
            title: "Valid",
            url: "https://example.com/" + i,
        }));
        Object.defineProperty(raw, 1000, {
            get() {
                throw new Error("budget exceeded");
            },
        });
        const result = normalizeNewsItemsWithQuality(raw);
        expect(result.items).toHaveLength(30);
        expect(result.quality).toMatchObject({
            rawItemCount: 1001,
            validItemCount: 1000,
            truncatedItemCount: 1,
        });
    });

    it("reports invalid, duplicate, and publication counters without changing normalized output", () => {
        const result = normalizeNewsItemsWithQuality([
            { title: "Valid", url: "https://example.com/a", pubDate: "2026-07-05T08:00:00.000Z" },
            { title: "Duplicate", url: "https://www.example.com/a" },
            { title: "", url: "https://example.com/b" },
            { title: "Missing URL", url: "" },
        ]);

        expect(result.items).toHaveLength(1);
        expect(result.quality).toEqual({
            rawItemCount: 4,
            validItemCount: 1,
            invalidItemCount: 2,
            duplicateItemCount: 1,
            publishedItemCount: 1,
            newestPublishedAt: Date.parse("2026-07-05T08:00:00.000Z"),
        });
    });
});
