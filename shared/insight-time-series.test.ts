import { it, expect, describe } from "vitest";

import { validateKeywordTrend, validateInsightTimeBuckets } from "./insight-time-series";
import { createNewsInsights, createKeywordTrends, createUpdateFrequency } from "./news-insights";

const startAt = Date.UTC(2026, 11, 16, 0);
const hour = 3_600_000;
const first = { startAt, endAt: startAt + hour, itemCount: 4, sourceCount: 2 };
const second = { startAt: startAt + hour, endAt: startAt + 2 * hour, itemCount: 3, sourceCount: 1 };
const empty = { startAt: startAt + 2 * hour, endAt: startAt + 3 * hour, itemCount: 0, sourceCount: 0 };

describe("insight time bucket contract", () => {
    it("preserves ordered contiguous buckets including zero buckets and exact counts", () => {
        const buckets = [first, second, empty];
        expect(validateInsightTimeBuckets(buckets)).toEqual({
            buckets,
            totalCount: 7,
            maxCount: 4,
            maxSourceCount: 2,
            sourceCountSum: 3,
        });
        expect(validateInsightTimeBuckets([])?.totalCount).toBe(0);
    });

    it.each(
        [
            null,
            {},
            [undefined],
            [{ ...first, startAt: 0 }],
            [{ ...first, startAt: 8_640_000_000_000_001 }],
            [{ ...first, endAt: 8_640_000_000_000_001 }],
            [{ ...first, endAt: first.startAt }],
            [{ ...first, endAt: first.startAt - 1 }],
            [{ ...first, startAt: first.startAt + 0.5 }],
            [{ ...first, startAt: String(first.startAt) }],
            [first, first],
            [second, first],
            [first, empty],
            [first, { ...second, startAt: second.startAt - 1 }],
            [first, { ...second, endAt: second.endAt + 1 }],
            [{ ...first, itemCount: -1 }],
            [{ ...first, itemCount: 3.5 }],
            [{ ...first, itemCount: Infinity }],
            [{ ...first, itemCount: "4" }],
            [{ ...first, itemCount: 0, sourceCount: 1 }],
            [{ ...first, sourceCount: 5 }],
            [{ ...first, sourceCount: 0 }],
            [{ ...first, sourceCount: -1 }],
            [{ ...first, sourceCount: 1.5 }],
            [{ ...first, itemCount: Number.MAX_SAFE_INTEGER }, second],
        ].map((value) => [value])
    )("rejects a malformed series %#", (value) => {
        expect(validateInsightTimeBuckets(value)).toBeNull();
    });

    it("accepts the actual 24-hour and 7-day producer series", () => {
        const generatedAt = startAt + 2 * hour;
        for (const trendWindow of ["24h", "7d"] as const) {
            const result = createUpdateFrequency([], { generatedAt, trendWindow });
            expect(validateInsightTimeBuckets(result)?.buckets).toEqual(result);
            expect(validateInsightTimeBuckets(result)?.totalCount).toBe(0);
            expect(createKeywordTrends([], { generatedAt, trendWindow })).toEqual([]);
        }
    });

    it("accepts nonempty frequency and keyword series produced across Beijing bins", () => {
        const generatedAt = startAt + 2 * hour;
        for (const trendWindow of ["24h", "7d"] as const) {
            const insights = createNewsInsights(
                [
                    {
                        id: "hackernews",
                        name: "Hacker News",
                        status: "success",
                        updatedTime: generatedAt,
                        items: [
                            {
                                id: "a",
                                title: "Rust runtime",
                                url: "https://example.test/a",
                                pubDate: generatedAt - 30 * 60_000,
                            },
                        ],
                    },
                    {
                        id: "weibo",
                        name: "Weibo",
                        status: "success",
                        updatedTime: generatedAt,
                        items: [
                            {
                                id: "b",
                                title: "Rust runtime update",
                                url: "https://example.test/b",
                                pubDate: generatedAt - 5 * hour,
                            },
                        ],
                    },
                ],
                { generatedAt, trendWindow }
            );
            expect(validateInsightTimeBuckets(insights.updateFrequency)?.totalCount).toBe(2);
            expect(insights.keywordTrends.length).toBeGreaterThan(0);
            expect(insights.keywordTrends.every((trend) => validateKeywordTrend(trend) !== null)).toBe(true);
        }
    });

    it("validates the keyword's total and feasible distinct-source union", () => {
        const valid = { buckets: [first, second], totalCount: 7, sourceCount: 2 };
        expect(validateKeywordTrend(valid)?.sourceCount).toBe(2);
        expect(validateKeywordTrend({ ...valid, sourceCount: 3 })?.sourceCount).toBe(3);
        for (const input of [
            null,
            { ...valid, totalCount: 8 },
            { ...valid, totalCount: "7" },
            { ...valid, sourceCount: 1 },
            { ...valid, sourceCount: 4 },
            { ...valid, sourceCount: 2.5 },
            { ...valid, buckets: [second, first] },
        ]) {
            expect(validateKeywordTrend(input)).toBeNull();
        }
    });
});
