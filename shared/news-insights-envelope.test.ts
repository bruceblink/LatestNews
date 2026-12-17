import { it, expect, describe } from "vitest";

import { classifyNewsInsightsEnvelope } from "./news-insights-envelope";

const generatedAt = 1795670000000;
const complete = {
    data: { generatedAt, sourceCount: 2, itemCount: 3 },
    meta: { generatedAt, requestedSourceCount: 2, resolvedSourceCount: 2, partial: false, omittedSourceIds: [] },
    errors: [],
};

describe("news insights envelope", () => {
    it.each([
        ["complete", complete],
        ["complete", { ...complete, data: { ...complete.data, itemCount: 0 } }],
        ["complete", { ...complete, errors: [{ sourceId: "", message: "Invalid source id" }] }],
        ["complete", { ...complete, errors: [{ message: "Remote request failed" }] }],
        ["complete", { ...complete, data: { ...complete.data, hotRankings: [null] } }],
        [
            "complete",
            {
                ...complete,
                data: { ...complete.data, generatedAt: 8_640_000_000_000_001 },
                meta: { ...complete.meta, generatedAt: 8_640_000_000_000_001 },
            },
        ],
        [
            "partial",
            {
                ...complete,
                meta: {
                    ...complete.meta,
                    requestedSourceCount: 3,
                    partial: true,
                    omittedSourceIds: ["ext.config.rss-feed"],
                },
                errors: [{ sourceId: "unknown", message: "Invalid source id" }],
            },
        ],
        [
            "empty",
            {
                ...complete,
                data: { ...complete.data, sourceCount: 0, itemCount: 0 },
                meta: { ...complete.meta, requestedSourceCount: 0, resolvedSourceCount: 0 },
            },
        ],
        [
            "unavailable",
            {
                ...complete,
                data: { ...complete.data, sourceCount: 0, itemCount: 0 },
                meta: {
                    ...complete.meta,
                    resolvedSourceCount: 0,
                    partial: true,
                    omittedSourceIds: ["weibo", "hackernews"],
                },
            },
        ],
        [
            "unavailable",
            {
                ...complete,
                data: { ...complete.data, sourceCount: 0, itemCount: 0 },
                meta: { ...complete.meta, requestedSourceCount: 0, resolvedSourceCount: 0 },
                errors: [{ sourceId: "bad", message: "Invalid source id" }],
            },
        ],
    ])("classifies a valid %s envelope", (state, value) => {
        expect(classifyNewsInsightsEnvelope(value)).toBe(state);
    });

    it.each([
        [null],
        [[]],
        [{ ...complete, data: [] }],
        [{ ...complete, meta: null }],
        [{ ...complete, errors: {} }],
        [{ ...complete, errors: [null] }],
        [{ ...complete, errors: [{ message: " " }] }],
        [{ ...complete, errors: [{ message: 404 }] }],
        [{ ...complete, errors: [{ message: "Failed", sourceId: 1 }] }],
        [{ ...complete, errors: [{ message: "Failed", code: null }] }],
        [{ ...complete, data: { ...complete.data, generatedAt: generatedAt + 1 } }],
        [{ ...complete, meta: { ...complete.meta, generatedAt: "now" } }],
        [
            {
                ...complete,
                meta: { ...complete.meta, generatedAt: Infinity },
                data: { ...complete.data, generatedAt: Infinity },
            },
        ],
        [{ ...complete, meta: { ...complete.meta, requestedSourceCount: 1 } }],
        [{ ...complete, meta: { ...complete.meta, requestedSourceCount: -1 } }],
        [{ ...complete, meta: { ...complete.meta, requestedSourceCount: 2.5 } }],
        [{ ...complete, meta: { ...complete.meta, requestedSourceCount: Number.MAX_SAFE_INTEGER + 1 } }],
        [{ ...complete, meta: { ...complete.meta, resolvedSourceCount: 1 } }],
        [{ ...complete, meta: { ...complete.meta, partial: "false" } }],
        [{ ...complete, meta: { ...complete.meta, partial: true } }],
        [{ ...complete, meta: { ...complete.meta, requestedSourceCount: 3, omittedSourceIds: ["weibo"] } }],
        [{ ...complete, meta: { ...complete.meta, requestedSourceCount: 3, partial: true, omittedSourceIds: [] } }],
        [
            {
                ...complete,
                meta: {
                    ...complete.meta,
                    requestedSourceCount: 4,
                    partial: true,
                    omittedSourceIds: ["weibo", "weibo"],
                },
            },
        ],
        [{ ...complete, meta: { ...complete.meta, requestedSourceCount: 3, partial: true, omittedSourceIds: [null] } }],
        [{ ...complete, meta: { ...complete.meta, requestedSourceCount: 3, partial: true, omittedSourceIds: [" "] } }],
        [{ ...complete, meta: { ...complete.meta, omittedSourceIds: "weibo" } }],
        [{ ...complete, data: { ...complete.data, sourceCount: 1 } }],
        [{ ...complete, data: { ...complete.data, sourceCount: "2" } }],
        [{ ...complete, data: { ...complete.data, itemCount: -1 } }],
        [{ ...complete, data: { ...complete.data, itemCount: 0.5 } }],
        [{ ...complete, data: { ...complete.data, itemCount: Number.MAX_SAFE_INTEGER + 1 } }],
        [
            {
                ...complete,
                data: { ...complete.data, sourceCount: 0 },
                meta: { ...complete.meta, requestedSourceCount: 0, resolvedSourceCount: 0 },
            },
        ],
    ])("rejects malformed snapshot %#", (value) => {
        expect(classifyNewsInsightsEnvelope(value)).toBeUndefined();
    });
});
