import type { NewsItem, SourceID, SourceResponse } from "@shared/types";

import { it, expect, describe } from "vitest";

import {
    isUnifiedFeedScope,
    createUnifiedFeedView,
    collectUnifiedFeedItems,
    getUnifiedFeedScopeSources,
    getUnifiedFeedVisibleItems,
    normalizeUnifiedFeedSearch,
    normalizeUnifiedFeedFilters,
} from "../shared/unified-feed";

const NOW = Date.parse("2026-07-05T08:00:00.000Z");

function createResponse(id: SourceID, name: string, items: NewsItem[]): SourceResponse {
    return {
        status: "success",
        id,
        name,
        updatedTime: NOW,
        items,
    };
}

function createItem(id: string, title: string, minutesAgo: number): NewsItem {
    return {
        id,
        title,
        url: `https://example.com/${id}`,
        pubDate: NOW - minutesAgo * 60 * 1000,
    };
}

describe("unified feed helpers", () => {
    it("resolves source scopes while filtering redirects", () => {
        expect(isUnifiedFeedScope("focus")).toBe(true);
        expect(isUnifiedFeedScope("unknown")).toBe(false);
        expect(getUnifiedFeedScopeSources("focus", ["weibo", "v2ex"] as SourceID[])).toEqual(["weibo", "v2ex-share"]);
        expect(getUnifiedFeedScopeSources("broad", [], 5)).toHaveLength(5);
    });

    it("collects feed items sorted by item or response time", () => {
        const items = collectUnifiedFeedItems([
            createResponse("weibo" as SourceID, "Weibo", [
                createItem("old", "old item", 30),
                createItem("new", "new item", 1),
            ]),
            createResponse("ithome" as SourceID, "IT Home", [
                {
                    id: "undated",
                    title: "undated item",
                    url: "https://example.com/undated",
                },
            ]),
        ]);

        expect(items.map((item) => item.title)).toEqual(["undated item", "new item", "old item"]);
        expect(items[0]).toMatchObject({
            sourceId: "ithome",
            sourceName: "IT Home",
            categoryId: "tech",
            categoryName: "科技",
        });
    });

    it("deduplicates canonical URLs and keeps every source mapping", () => {
        const items = collectUnifiedFeedItems([
            createResponse("weibo" as SourceID, "微博", [
                {
                    id: "raw-weibo",
                    title: "同一篇报道（微博）",
                    url: "https://m.example.com/story?utm_source=weibo",
                    pubDate: NOW - 5 * 60 * 1000,
                },
            ]),
            createResponse("ithome" as SourceID, "IT Home", [
                {
                    id: "raw-ithome",
                    title: "同一篇报道（IT Home）",
                    url: "https://www.example.com/story",
                    pubDate: NOW - 60 * 1000,
                },
            ]),
        ]);

        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({
            canonicalUrl: "https://example.com/story",
            sourceIds: ["ithome", "weibo"],
            sourceNames: ["IT Home", "微博"],
            title: "同一篇报道（IT Home）",
        });

        const view = createUnifiedFeedView(
            [
                createResponse("weibo" as SourceID, "微博", [
                    { id: "raw-weibo", title: "报道", url: "https://m.example.com/story?utm_source=weibo" },
                ]),
                createResponse("ithome" as SourceID, "IT Home", [
                    { id: "raw-ithome", title: "报道", url: "https://www.example.com/story" },
                ]),
            ],
            { sourceId: "weibo" }
        );
        expect(view.items).toHaveLength(1);
        expect(view.totalItemCount).toBe(1);
        expect(view.sourceSummaries.map((summary) => [summary.sourceId, summary.itemCount])).toEqual([
            ["ithome", 1],
            ["weibo", 1],
        ]);

        expect(
            createUnifiedFeedView(
                [
                    createResponse("weibo" as SourceID, "微博", [
                        { id: "raw-weibo", title: "报道", url: "https://m.example.com/story?utm_source=weibo" },
                    ]),
                ],
                { hiddenUrls: ["https://www.example.com/story"] }
            ).items
        ).toHaveLength(0);
    });

    it("normalizes filters and creates feed summaries", () => {
        const view = createUnifiedFeedView(
            [
                createResponse("weibo" as SourceID, "Weibo", [
                    createItem("china-ai", "国内 AI 热点", 5),
                    createItem("china-market", "国内市场观察", 10),
                ]),
                createResponse("ithome" as SourceID, "IT Home", [createItem("tech-ai", "AI 产品更新", 3)]),
            ],
            {
                keyword: " AI ",
                categoryId: "tech",
                hiddenUrls: ["https://example.com/tech-ai"],
                since: NOW - 5 * 60 * 1000,
                limit: 1,
            }
        );

        expect(normalizeUnifiedFeedFilters({ sourceId: "missing-source" as SourceID })).toEqual({});
        expect(view.totalItemCount).toBe(3);
        expect(view.filteredItemCount).toBe(0);
        expect(view.items.map((item) => item.id)).toEqual([]);
        expect(view.activeFilters).toMatchObject({
            keyword: "AI",
            categoryId: "tech",
            since: NOW - 5 * 60 * 1000,
            limit: 1,
            hiddenUrls: ["https://example.com/tech-ai"],
        });
        expect(view.sourceSummaries).toEqual([]);
        expect(view.categorySummaries).toEqual([]);
    });

    it("normalizes deep-link search params for feed filters", () => {
        expect(
            normalizeUnifiedFeedSearch({
                q: " AI ",
                scope: "broad",
                source: "weibo",
                category: "china",
                since: "3d",
            })
        ).toEqual({
            q: "AI",
            scope: "broad",
            source: "weibo",
            category: "china",
            since: "3d",
        });

        expect(
            normalizeUnifiedFeedSearch({
                q: " ",
                scope: "missing",
                source: "missing-source",
                category: "missing",
                since: "30d",
            })
        ).toEqual({});
    });

    it("bounds the rendered feed page without mutating source order", () => {
        const items = ["first", "second", "third"];

        expect(getUnifiedFeedVisibleItems(items, 2)).toEqual(["first", "second"]);
        expect(getUnifiedFeedVisibleItems(items, Number.POSITIVE_INFINITY)).toEqual([]);
        expect(getUnifiedFeedVisibleItems(items, -1)).toEqual([]);
        expect(items).toEqual(["first", "second", "third"]);
    });
});
