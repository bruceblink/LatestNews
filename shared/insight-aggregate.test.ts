import { it, expect, describe } from "vitest";

import { createNewsInsights } from "./news-insights";
import { validateCategoryShares, validateSourceActivity } from "./insight-aggregate";

const tech = { categoryId: "tech", categoryName: "科技", itemCount: 2, sourceCount: 1, ratio: 0.67 };
const china = { categoryId: "china", categoryName: "国内", itemCount: 1, sourceCount: 1, ratio: 0.33 };
const hn = { sourceId: "hackernews", sourceName: "Hacker News", itemCount: 2 };
const wb = { sourceId: "weibo", sourceName: "微博", itemCount: 1 };
const max = Number.MAX_SAFE_INTEGER;

describe("validateCategoryShares", () => {
    it("accepts rounded shares, ordered categories and inactive resolved sources", () => {
        expect(validateCategoryShares([tech, china], 3, 5)).toEqual({ items: [tech, china], totalCount: 3 });
        const thirds = [tech, china, { ...china, categoryId: "world" }].map((row) => ({
            ...row,
            itemCount: 1,
            ratio: 0.33,
        }));
        expect(validateCategoryShares(thirds, 3, 3)?.totalCount).toBe(3);
        expect(
            validateCategoryShares(
                [
                    { ...tech, itemCount: 999, ratio: 1 },
                    { ...china, ratio: 0 },
                ],
                1000,
                2
            )
        ).not.toBeNull();
    });

    it("accepts a genuine empty result, not an absent or truncated list", () => {
        expect(validateCategoryShares([], 0, 3)).toEqual({ items: [], totalCount: 0 });
        expect(validateCategoryShares([], 3, 3)).toBeNull();
        expect(validateCategoryShares(undefined, 0, 0)).toBeNull();
    });

    it.each([
        ["not an array", null, 3, 3],
        ["null row", [null], 3, 3],
        ["bad snapshot total", [tech, china], "3", 3],
        ["fractional snapshot source count", [tech, china], 3, 2.5],
        ["unknown column", [{ ...tech, categoryId: "invalid" }, china], 3, 3],
        ["blank label", [{ ...tech, categoryName: "" }, china], 3, 3],
        ["duplicate category", [tech, { ...china, categoryId: "tech" }], 3, 3],
        ["wrong ratio", [{ ...tech, ratio: 0.66 }, china], 3, 3],
        ["NaN ratio", [{ ...tech, ratio: Number.NaN }, china], 3, 3],
        ["string ratio", [{ ...tech, ratio: "0.67" }, china], 3, 3],
        ["negative count", [{ ...tech, itemCount: -1 }, china], 3, 3],
        ["fractional count", [{ ...tech, itemCount: 2.5 }, china], 3, 3],
        ["zero-count row", [tech, china, { ...china, categoryId: "world", itemCount: 0, ratio: 0 }], 3, 3],
        ["zero sources", [{ ...tech, sourceCount: 0 }, china], 3, 3],
        ["more sources than items", [tech, { ...china, sourceCount: 2 }], 3, 3],
        ["source count exceeds snapshot", [tech, china], 3, 1],
        [
            "missing items",
            [
                { ...tech, ratio: 0.5 },
                { ...china, ratio: 0.25 },
            ],
            4,
            3,
        ],
        ["unordered counts", [china, tech], 3, 3],
        [
            "overflow",
            [
                { ...tech, itemCount: max, ratio: 1 },
                { ...china, ratio: 0 },
            ],
            max,
            3,
        ],
    ])("rejects %s", (_name, rows, total, sources) => {
        expect(validateCategoryShares(rows, total, sources)).toBeNull();
    });
});

describe("validateSourceActivity", () => {
    it("accepts empty and populated snapshots with inactive sources and runtime IDs", () => {
        expect(validateSourceActivity([], 0, 4)).toEqual({ items: [], totalCount: 0, maxCount: 0 });
        expect(validateSourceActivity([hn, wb], 3, 5)).toMatchObject({ items: [hn, wb], totalCount: 3, maxCount: 2 });
        expect(validateSourceActivity([{ sourceId: "plugin:custom", itemCount: 3 }], 3, 5)?.maxCount).toBe(3);
    });

    it.each([
        ["missing list", undefined, 0, 0],
        ["null row", [null], 1, 1],
        ["missing items", [hn], 3, 2],
        ["excess items", [hn, wb], 2, 2],
        ["too many sources", [hn, wb], 3, 1],
        ["duplicate ID", [hn, { ...wb, sourceId: hn.sourceId }], 3, 2],
        ["invalid ID", [{ ...hn, sourceId: "" }, wb], 3, 2],
        ["padded ID", [{ ...hn, sourceId: " hackernews " }, wb], 3, 2],
        ["invalid name", [{ ...hn, sourceName: 4 }, wb], 3, 2],
        ["negative count", [{ ...hn, itemCount: -2 }, wb], 3, 2],
        ["fractional count", [{ ...hn, itemCount: 2.5 }, wb], 3, 2],
        ["zero count", [hn, wb, { sourceId: "bbc", itemCount: 0 }], 3, 3],
        ["bad total", [hn, wb], "3", 2],
        ["bad source count", [hn, wb], 3, -1],
        ["unordered counts", [wb, hn], 3, 2],
        ["overflow", [{ ...hn, itemCount: max }, wb], max, 2],
        [
            "invalid hidden row",
            [...Array.from({ length: 8 }, (_, index) => ({ sourceId: `source-${index}`, itemCount: 1 })), null],
            9,
            9,
        ],
    ])("rejects %s", (_name, rows, total, sources) => {
        expect(validateSourceActivity(rows, total, sources)).toBeNull();
    });
});

it("accepts actual producer output with inactive sources, multiple categories and duplicate responses", () => {
    const generatedAt = Date.UTC(2026, 11, 17, 2);
    const data = createNewsInsights(
        [
            {
                id: "hackernews",
                name: "Hacker News",
                status: "success",
                updatedTime: generatedAt,
                items: [{ id: "a", title: "Rust runtime", url: "https://example.test/a" }],
            },
            {
                id: "hackernews",
                name: "Hacker News",
                status: "success",
                updatedTime: generatedAt,
                items: [{ id: "b", title: "Rust compiler", url: "https://example.test/b" }],
            },
            {
                id: "weibo",
                name: "微博",
                status: "success",
                updatedTime: generatedAt,
                items: [{ id: "c", title: "新闻快报", url: "https://example.test/c" }],
            },
            { id: "v2ex", name: "V2EX", status: "success", updatedTime: generatedAt, items: [] },
        ],
        { generatedAt }
    );
    expect(data.itemCount).toBe(3);
    expect(data.sourceCount).toBe(3);
    expect(validateCategoryShares(data.categoryShares, data.itemCount, data.sourceCount)?.totalCount).toBe(3);
    expect(validateSourceActivity(data.sourceActivity, data.itemCount, data.sourceCount)?.items).toHaveLength(2);
});
