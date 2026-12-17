import { it, expect, describe } from "vitest";

import { validateKeywordTrends } from "./insight-keyword-trends";
import { createNewsInsights, createUpdateFrequency } from "./news-insights";

const generatedAt = Date.UTC(2026, 11, 17, 2);
const snapshot = { generatedAt, itemCount: 5, sourceCount: 3, trendWindow: "24h" as const };
const grid = createUpdateFrequency([], snapshot);

function trend(term = "rust", count = 2, sources = 1) {
    return {
        term,
        totalCount: count,
        sourceCount: sources,
        buckets: grid.map((bucket, i) =>
            i === grid.length - 1 ? { ...bucket, itemCount: count, sourceCount: sources } : bucket
        ),
    };
}

const frequency = trend("frequency", 4, 2).buckets;
const valid = trend();
const check = (items: unknown, context = snapshot, bins: unknown = frequency) =>
    validateKeywordTrends(items, context, bins);

describe("keyword collection display contract", () => {
    it("preserves overlapping terms, original slots and exact counts", () => {
        const rows = check([trend("rust", 4, 2), trend("runtime", 4, 2), trend("系统", 2)]);
        expect(rows?.map((r) => [r.term, r.series?.totalCount])).toEqual([
            ["rust", 4],
            ["runtime", 4],
            ["系统", 2],
        ]);
        expect(check([])).toEqual([]);
    });

    it.each([null, {}, "keyword", 42])("rejects a non-array collection %#", (items) => {
        expect(check(items)).toBeNull();
    });

    it.each([
        null,
        42,
        [],
        {},
        { ...valid, term: null },
        { ...valid, term: {} },
        { ...valid, term: "" },
        { ...valid, term: " rust " },
    ])("isolates an invalid identity %#", (value) => {
        const rows = check([value, trend("peer")]);
        expect(rows?.[0]).toEqual({ term: undefined, series: null });
        expect(rows?.[1].series?.totalCount).toBe(2);
    });

    it("isolates every duplicate, including an invalid hidden identity, without promoting rows", () => {
        const rows = check([
            valid,
            ...Array.from({ length: 5 }, (_, i) => trend("peer-" + i)),
            { ...valid, buckets: null },
        ]);
        expect(rows?.length).toBe(7);
        expect(rows?.[0]).toEqual({ term: undefined, series: null });
        expect(rows?.[6]).toEqual({ term: undefined, series: null });
        expect(rows?.slice(1, 6).every((row) => Boolean(row.series))).toBe(true);
    });

    it.each([
        { ...valid, totalCount: 3 },
        { ...valid, sourceCount: 2 },
        trend("rust", 0, 0),
        trend("rust", 6, 2),
        trend("rust", 4, 4),
        { ...valid, buckets: [] },
        { ...valid, buckets: valid.buckets.slice(1) },
        { ...valid, buckets: valid.buckets.map((b) => ({ ...b, startAt: b.startAt + 1, endAt: b.endAt + 1 })) },
        { ...valid, buckets: createUpdateFrequency([], { ...snapshot, trendWindow: "7d" }) },
        trend("rust", 5, 2),
        trend("rust", 3, 3),
    ])("isolates inconsistent series %#", (value) => {
        const rows = check([value, trend("peer")]);
        expect(rows?.[0]).toEqual({ term: "rust", series: null });
        expect(rows?.[1].series?.totalCount).toBe(2);
    });

    it("rejects contradictory count/source order without guessing which row is wrong", () => {
        expect(check([trend("rust", 1), trend("runtime", 2)])).toBeNull();
        expect(check([trend("rust", 3, 1), trend("runtime", 3, 2)])).toBeNull();
        expect(check([trend("rust", 3, 2), trend("runtime", 3, 1)])?.every((r) => r.series !== null)).toBe(true);
    });

    it("does not trust independently invalid frequency; still enforces snapshot and grid", () => {
        for (const bins of [null, [], [...frequency, frequency[0]], trend("bad", 6, 2).buckets]) {
            expect(check([valid], snapshot, bins)?.[0].series?.totalCount).toBe(2);
            expect(check([trend("rust", 6, 2)], snapshot, bins)?.[0].series).toBeNull();
        }
    });

    it.each([
        { ...snapshot, itemCount: -1 },
        { ...snapshot, sourceCount: 1.5 },
        { ...snapshot, generatedAt: 0 },
        { ...snapshot, generatedAt: NaN },
        { ...snapshot, generatedAt: 8_640_000_000_000_000 },
    ])("rejects unusable snapshot bounds %#", (context) => {
        expect(check([valid], context)).toBeNull();
    });

    it("accepts real results for both windows with overlapping terms, partial temporal coverage and empty bins", () => {
        for (const trendWindow of ["24h", "7d"] as const) {
            const insights = createNewsInsights(
                [
                    {
                        id: "hackernews",
                        status: "success",
                        updatedTime: generatedAt,
                        items: [
                            {
                                id: "a",
                                title: "Rust runtime systems",
                                url: "https://example.test/a",
                                pubDate: generatedAt,
                            },
                            {
                                id: "b",
                                title: "Rust runtime update",
                                url: "https://example.test/b",
                                pubDate: generatedAt - 5 * 3_600_000,
                            },
                        ],
                    },
                    {
                        id: "weibo",
                        status: "success",
                        updatedTime: generatedAt,
                        items: [
                            {
                                id: "c",
                                title: "Rust runtime systems",
                                url: "https://example.test/c",
                                pubDate: generatedAt - 8 * 24 * 3_600_000,
                            },
                        ],
                    },
                ],
                { generatedAt, trendWindow }
            );
            const rows = validateKeywordTrends(
                insights.keywordTrends,
                { ...insights, trendWindow },
                insights.updateFrequency
            );
            expect(rows?.length).toBeGreaterThan(1);
            expect(rows?.every((r) => r.series !== null)).toBe(true);
            expect(rows?.map((r) => r.term)).toEqual(insights.keywordTrends.map((r) => r.term));
        }
    });
});
