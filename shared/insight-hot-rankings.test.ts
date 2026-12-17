import { it, expect, describe } from "vitest";

import { createNewsInsights } from "./news-insights";
import { validateHotRankings } from "./insight-hot-rankings";

const hot = {
    id: "topic-a",
    rank: 1,
    title: "Rust runtime",
    url: "https://example.test/rust",
    sourceId: "hackernews",
    sourceName: "Hacker News",
    score: 100,
    sources: ["hackernews", "weibo"],
    itemCount: 3,
    signals: {
        sourceCoverage: 2,
        duplicateCount: 3,
        recencyScore: 0.5,
        sourceWeight: 0.8,
        categoryWeight: 1.2,
        readPenalty: 20,
        categoryDistribution: [
            { categoryId: "tech", categoryName: "科技", itemCount: 2, sourceCount: 1 },
            { categoryId: "china", categoryName: "国内", itemCount: 1, sourceCount: 1 },
        ],
        rankingReason: "Fixture.",
    },
};
const peer = { ...hot, id: "topic-b", rank: 2 };
const signals = (changes: Record<string, unknown>) => ({ ...hot, signals: { ...hot.signals, ...changes } });
const dist = hot.signals.categoryDistribution;

describe("validateHotRankings", () => {
    it("accepts limited rankings, tied scores, repeated URLs and inactive sources", () => {
        const rows = validateHotRankings([hot, peer], 9, 5);
        expect(rows?.map((row) => row?.rank)).toEqual([1, 2]);
        expect(rows?.[0]).toMatchObject({ id: hot.id, itemCount: 3, sources: hot.sources, score: hot.score });
        expect(validateHotRankings([], 9, 5)).toEqual([]);
        expect(validateHotRankings([], 0, 0)).toEqual([]);
    });

    it.each([
        ["not array", null, 6, 2],
        ["invalid snapshot count", [hot], "6", 2],
        ["negative snapshot count", [hot], -1, 2],
        ["fractional source count", [hot], 6, 2.5],
        ["total exceeds snapshot", [hot, peer], 5, 2],
        ["score increases", [hot, { ...peer, score: 101 }], 6, 2],
        ["union exceeds snapshot", [hot, { ...peer, sources: ["hackernews", "v2ex"] }], 6, 2],
    ])("rejects entire ranking: %s", (_name, rows, total, sources) => {
        expect(validateHotRankings(rows, total, sources)).toBeNull();
    });

    it.each([
        ["null row", null],
        ["blank ID", { ...hot, id: "" }],
        ["padded ID", { ...hot, id: " topic-a " }],
        ["wrong rank", { ...hot, rank: 2 }],
        ["fractional rank", { ...hot, rank: 1.5 }],
        ["string rank", { ...hot, rank: "1" }],
        ["blank title", { ...hot, title: "" }],
        ["invalid URL", { ...hot, url: "invalid" }],
        ["invalid representative source", { ...hot, sourceId: "" }],
        ["source absent from coverage", { ...hot, sourceId: "v2ex" }],
        ["invalid name type", { ...hot, sourceName: 2 }],
        ["nonfinite score", { ...hot, score: Infinity }],
        ["negative score", { ...hot, score: -1 }],
        ["string score", { ...hot, score: "100" }],
        ["zero count", { ...hot, itemCount: 0 }],
        ["unsafe count", { ...hot, itemCount: Number.MAX_SAFE_INTEGER + 1 }],
        ["too few items for sources", { ...hot, itemCount: 1 }],
        ["count exceeds snapshot", { ...hot, itemCount: 10 }],
        ["duplicate sources", { ...hot, sources: ["hackernews", "hackernews"] }],
        ["malformed source list", { ...hot, sources: null }],
        ["missing signals", { ...hot, signals: undefined }],
        ["wrong source coverage", signals({ sourceCoverage: 3 })],
        ["wrong duplicate count", signals({ duplicateCount: 2 })],
        ["nonfinite recency", signals({ recencyScore: NaN })],
        ["recency above one", signals({ recencyScore: 1.1 })],
        ["negative source weight", signals({ sourceWeight: -1 })],
        ["nonfinite category weight", signals({ categoryWeight: Infinity })],
        ["unexpected read penalty", signals({ readPenalty: 1 })],
        ["empty reason", signals({ rankingReason: "" })],
        ["empty categories", signals({ categoryDistribution: [] })],
        ["duplicate category", signals({ categoryDistribution: [dist[0], { ...dist[1], categoryId: "tech" }] })],
        ["unknown category", signals({ categoryDistribution: [dist[0], { ...dist[1], categoryId: "invalid" }] })],
        ["category count mismatch", signals({ categoryDistribution: [{ ...dist[0], itemCount: 1 }, dist[1]] })],
        ["category source mismatch", signals({ categoryDistribution: [{ ...dist[0], sourceCount: 2 }, dist[1]] })],
        ["category source exceeds count", signals({ categoryDistribution: [dist[0], { ...dist[1], sourceCount: 2 }] })],
    ])("isolates %s while preserving the valid rank", (_name, row) => {
        const rows = validateHotRankings([row, peer], 9, 2);
        expect(rows?.[0]).toBeNull();
        expect(rows?.[1]?.rank).toBe(2);
    });

    it("marks duplicate display IDs even beyond the visible limit or in malformed rows", () => {
        const rows = validateHotRankings([hot, peer, { id: hot.id }], 9, 2);
        expect(rows?.map((row) => row?.id ?? null)).toEqual([null, peer.id, null]);
    });

    it.each([undefined, -1, 8_640_000_000_000_001, "bad date", Date.UTC(2026, 11, 17)])(
        "preserves publication-time degradation for %s",
        (publishedAt) => {
            expect(validateHotRankings([{ ...hot, publishedAt }], 3, 2)?.[0]?.publishedAt).toBe(publishedAt);
            expect(validateHotRankings([{ ...hot, publishedAt }], 3, 2)?.[0]?.id).toBe(hot.id);
        }
    );

    it("allows extension source IDs and falls back for blank optional source names", () => {
        const row = validateHotRankings(
            [{ ...hot, sourceId: "custom:plugin", sourceName: " ", sources: ["custom:plugin", "weibo"] }],
            3,
            2
        )?.[0];
        expect(row).toMatchObject({ sourceId: "custom:plugin", sourceName: undefined });
    });

    it("accepts actual producer ranking with rounded signals and grouped articles", () => {
        const now = Date.UTC(2026, 11, 17);
        const result = createNewsInsights(
            [
                {
                    id: "hackernews",
                    name: "Hacker News",
                    status: "success",
                    updatedTime: now,
                    items: [
                        { id: "a", title: "Rust runtime update", url: "https://example.test/rust" },
                        { id: "b", title: "Programming systems discussion", url: "https://example.test/systems" },
                    ],
                },
                {
                    id: "weibo",
                    name: "微博",
                    status: "success",
                    updatedTime: now,
                    items: [{ id: "c", title: "Rust runtime update", url: "https://example.test/rust" }],
                },
            ],
            {
                generatedAt: now,
                sourceWeights: { hackernews: 1.333, weibo: 0.777 },
                readUrls: ["https://example.test/rust"],
            }
        );
        expect(result.hotRankings.length).toBeGreaterThan(1);
        const rows = validateHotRankings(result.hotRankings, result.itemCount, result.sourceCount);
        expect(rows?.every((row) => row !== null)).toBe(true);
        expect(rows?.map((row) => row?.rank)).toEqual(result.hotRankings.map((row) => row.rank));
    });
});
