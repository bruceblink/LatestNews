import { it, expect, describe } from "vitest";

import {
    validateSourceResponse,
    validateSourceBatchResponse,
    validateSourceItemsResponse,
} from "./source-response-schema";

const source = {
    id: "hackernews",
    status: "success",
    updatedTime: 100,
    items: [{ id: "one", title: "Article", url: "https://example.test/news", pubDate: 200_000_000_000 }],
};
const batch = {
    data: [source],
    meta: {
        generatedAt: 100,
        requestedSourceCount: 1,
        resolvedSourceCount: 1,
        partial: false,
        omittedSourceIds: [],
        itemCount: 1,
        unfilteredItemCount: 1,
        filters: { sourceIds: ["hackernews"], columns: [], types: [] },
    },
    errors: [],
};

describe("source response contract", () => {
    it("accepts complete, partial and explicitly empty responses", () => {
        expect(validateSourceBatchResponse(batch)).toEqual(batch);
        expect(
            validateSourceBatchResponse({
                ...batch,
                data: [],
                meta: {
                    ...batch.meta,
                    resolvedSourceCount: 0,
                    partial: true,
                    omittedSourceIds: ["hackernews"],
                    itemCount: 0,
                    unfilteredItemCount: 0,
                },
            }).meta.partial
        ).toBe(true);
        expect(validateSourceResponse({ ...source, status: "empty", items: [] }).items).toEqual([]);
    });

    it.each([
        { ...source, status: "unknown" },
        { ...source, items: [{ title: "No ID", url: "https://example.test" }] },
        { ...source, items: [{ ...source.items[0], title: 123 }] },
        { ...source, items: [{ ...source.items[0], title: "x".repeat(501) }] },
        { ...source, items: [{ ...source.items[0], url: "javascript:alert(1)" }] },
        { ...source, items: [{ ...source.items[0], mobileUrl: "javascript:alert(1)" }] },
        { ...source, items: Array(31).fill(source.items[0]) },
    ])("rejects invalid source payload %#", (value) => {
        expect(() => validateSourceResponse(value)).toThrow("新闻来源响应格式无效");
    });

    it("rejects a huge batch before inspecting elements and verifies envelope counts", () => {
        const data = Array(101).fill(source);
        Object.defineProperty(data, 0, {
            get() {
                throw new Error("unexpected traversal");
            },
        });
        expect(() => validateSourceBatchResponse({ ...batch, data })).toThrow("新闻来源响应格式无效");
        expect(() => validateSourceBatchResponse({ ...batch, meta: { ...batch.meta, itemCount: 9 } })).toThrow();
        expect(() => validateSourceBatchResponse({ ...batch, data: [source, source] })).toThrow();
        expect(() => validateSourceBatchResponse({ ...batch, meta: undefined })).toThrow();
    });

    it("requires batch response filters to match the request", () => {
        const filters = { ...batch.meta.filters, since: 200_000_000_000, limit: 1 };
        const response = { ...batch, meta: { ...batch.meta, filters } };
        expect(validateSourceBatchResponse(response, { since: "200000000", limit: "1" })).toEqual(response);
        expect(() => validateSourceBatchResponse(batch, { since: "200000000" })).toThrow();
        expect(() => validateSourceBatchResponse(batch, { limit: 1 })).toThrow();
        expect(() => validateSourceBatchResponse(response, { since: "200000001", limit: 1 })).toThrow();
        expect(() => validateSourceBatchResponse(response, { since: "200000000", limit: 2 })).toThrow();
        expect(() => validateSourceBatchResponse(response, {})).toThrow();
        expect(validateSourceBatchResponse(batch, { since: "", limit: "" })).toEqual(batch);
        expect(() => validateSourceBatchResponse(batch, { since: "bad" })).toThrow();
        expect(() => validateSourceBatchResponse(batch, { limit: 0 })).toThrow();
    });

    it("requires normalized column and type echoes without deriving remote source membership", () => {
        const payload = { column: [" tech ", "", "tech"], type: " hottest " };
        const response = {
            ...batch,
            meta: {
                ...batch.meta,
                filters: { ...batch.meta.filters, columns: ["tech", "tech"], types: ["hottest"] },
            },
        };
        expect(validateSourceBatchResponse(response, payload)).toEqual(response);
        expect(validateSourceBatchResponse(batch, { column: "", type: [" "] })).toEqual(batch);
    });

    it.each([
        { payload: { column: "tech" }, columns: [], types: [] },
        { payload: { type: "hottest" }, columns: [], types: ["realtime"] },
        { payload: { column: ["tech", "china"] }, columns: ["china", "tech"], types: [] },
        { payload: { type: ["hottest", "hottest"] }, columns: [], types: ["hottest"] },
        { payload: {}, columns: ["tech"], types: [] },
        { payload: {}, columns: [], types: ["hottest"] },
    ])("rejects mismatched batch selector echoes %#", ({ payload, columns, types }) => {
        const response = { ...batch, meta: { ...batch.meta, filters: { ...batch.meta.filters, columns, types } } };
        expect(() => validateSourceBatchResponse(response, payload)).toThrow("新闻来源响应格式无效");
    });

    it("allows legitimate partial responses that echo an invalid selector and include its error", () => {
        const response = {
            ...batch,
            meta: { ...batch.meta, partial: true, filters: { ...batch.meta.filters, columns: ["unknown"] } },
            errors: [{ message: "Invalid column filter: unknown" }],
        };
        expect(validateSourceBatchResponse(response, { column: "unknown" })).toEqual(response);
    });

    it("rejects an unrelated selected source even when the batch is internally consistent", () => {
        expect(() => validateSourceBatchResponse(batch, { sources: ["weibo"] })).toThrow("新闻来源响应格式无效");
    });

    it("rejects an unrelated omitted source in an otherwise valid batch", () => {
        const response = {
            ...batch,
            meta: {
                ...batch.meta,
                requestedSourceCount: 2,
                partial: true,
                omittedSourceIds: ["weibo"],
                filters: { ...batch.meta.filters, sourceIds: ["hackernews", "weibo"] },
            },
        };
        expect(() => validateSourceBatchResponse(response, { sources: ["hackernews"] })).toThrow(
            "新闻来源响应格式无效"
        );
    });

    it("rejects source-specific errors unrelated to explicit selection", () => {
        const response = {
            ...batch,
            meta: { ...batch.meta, partial: true },
            errors: [{ sourceId: "weibo", message: "unrelated error" }],
        };
        expect(() => validateSourceBatchResponse(response, { source: "hackernews" })).toThrow("新闻来源响应格式无效");
    });

    it("accepts explicit sources, canonical redirects and unknown remote IDs without a local catalog lookup", () => {
        for (const id of ["v2ex-share", "ext.remote-provider.latest", "unknown-remote-source"]) {
            const response = {
                ...batch,
                data: [{ ...source, id }],
                meta: { ...batch.meta, filters: { ...batch.meta.filters, sourceIds: [id] } },
            };
            expect(validateSourceBatchResponse(response, { source: id === "v2ex-share" ? " v2ex " : id })).toEqual(
                response
            );
        }
        expect(
            validateSourceBatchResponse(batch, { source: ["hackernews"], sources: ["hackernews", "hackernews"] })
        ).toEqual(batch);
    });

    it.each([
        batch,
        { ...batch, meta: { ...batch.meta, partial: true, requestedSourceCount: 2 } },
        {
            ...batch,
            meta: { ...batch.meta, partial: true, requestedSourceCount: 2 },
            errors: [{ message: "collector failed" }],
        },
    ])("rejects silently missing requested sources %#", (response) => {
        expect(() => validateSourceBatchResponse(response, { sources: ["hackernews", "weibo"] })).toThrow(
            "新闻来源响应格式无效"
        );
    });

    it("accounts for explicitly omitted sources and source-specific redirect diagnostics", () => {
        const omitted = {
            ...batch,
            meta: {
                ...batch.meta,
                requestedSourceCount: 2,
                partial: true,
                omittedSourceIds: ["weibo"],
                filters: { ...batch.meta.filters, sourceIds: ["hackernews", "weibo"] },
            },
        };
        expect(validateSourceBatchResponse(omitted, { sources: ["hackernews", "weibo"] })).toEqual(omitted);
        for (const id of ["v2ex", "v2ex-share"]) {
            const rejected = {
                ...batch,
                meta: { ...batch.meta, requestedSourceCount: 2, partial: true },
                errors: [{ sourceId: id, message: "Unavailable" }],
            };
            expect(validateSourceBatchResponse(rejected, { sources: ["hackernews", "v2ex"] })).toEqual(rejected);
        }
        const alias = {
            ...batch,
            data: [{ ...source, id: "v2ex-share" }],
            meta: { ...batch.meta, filters: { ...batch.meta.filters, sourceIds: ["v2ex-share"] } },
        };
        expect(validateSourceBatchResponse(alias, { sources: ["v2ex", "v2ex-share"] })).toEqual(alias);
    });

    it("keeps invalid explicit source diagnostics, legitimate partial batches and remote selector expansion", () => {
        const response = {
            ...batch,
            meta: { ...batch.meta, requestedSourceCount: 2, partial: true },
            errors: [{ sourceId: "unknown-remote-source", message: "Invalid source id" }],
        };
        expect(validateSourceBatchResponse(response, { sources: ["hackernews", "unknown-remote-source"] })).toEqual(
            response
        );
        const expanded = { ...batch, meta: { ...batch.meta, filters: { ...batch.meta.filters, columns: ["tech"] } } };
        expect(validateSourceBatchResponse(expanded, { source: "weibo", column: "tech" })).toEqual(expanded);
    });

    it("requires single source response filters to match the request", () => {
        const response = {
            data: source,
            meta: {
                generatedAt: 100,
                sourceId: "hackernews",
                status: "success",
                itemCount: 1,
                unfilteredItemCount: 1,
                since: 200_000_000_000,
                limit: 1,
            },
            errors: [],
        };
        expect(validateSourceItemsResponse(response, "hackernews", { since: "200000000", limit: "1" })).toEqual(
            response
        );
        expect(() =>
            validateSourceItemsResponse({ ...response, meta: { ...response.meta, since: undefined } }, "hackernews", {
                since: 200_000_000_000,
                limit: 1,
            })
        ).toThrow("新闻来源响应格式无效");
        expect(() =>
            validateSourceItemsResponse({ ...response, meta: { ...response.meta, limit: undefined } }, "hackernews", {
                since: 200_000_000_000,
                limit: 1,
            })
        ).toThrow("新闻来源响应格式无效");
        expect(
            validateSourceItemsResponse(
                { ...response, meta: { ...response.meta, since: undefined, limit: undefined } },
                "hackernews"
            )
        ).toEqual({ ...response, meta: { ...response.meta, since: undefined, limit: undefined } });
    });

    it.each([
        { pubDate: 199_999_999_999 },
        { pubDate: undefined },
        { pubDate: "2026-02-30" },
        { pubDate: "invalid", extra: { date: 200_000_000_000 } },
    ])("rejects out-of-window items despite matching filter metadata %#", (dates) => {
        const invalid = { ...source, items: [{ ...source.items[0], ...dates }] };
        const since = 200_000_000_000;
        const single = {
            data: invalid,
            meta: {
                generatedAt: 100,
                sourceId: "hackernews",
                status: "success",
                itemCount: 1,
                unfilteredItemCount: 1,
                since,
            },
            errors: [],
        };
        const invalidBatch = {
            ...batch,
            data: [invalid],
            meta: { ...batch.meta, filters: { ...batch.meta.filters, since } },
        };
        expect(() => validateSourceItemsResponse(single, "hackernews", { since })).toThrow("新闻来源响应格式无效");
        expect(() => validateSourceBatchResponse(invalidBatch, { since })).toThrow("新闻来源响应格式无效");
        expect(() => validateSourceItemsResponse(single, "hackernews")).toThrow("新闻来源响应格式无效");
        expect(() => validateSourceBatchResponse(invalidBatch)).toThrow("新闻来源响应格式无效");
    });

    it.each([
        { dates: [{ pubDate: 200_000_000_000 }] },
        { dates: [{ pubDate: "200000000" }] },
        { dates: [{ pubDate: undefined, extra: { date: 200_000_000_000 } }] },
        { dates: [] },
    ])("accepts eligible items and empty filtered results %#", ({ dates }) => {
        const data = { ...source, items: dates.map((date) => ({ ...source.items[0], ...date })) };
        const since = 200_000_000_000;
        const itemCount = data.items.length;
        const single = {
            data,
            meta: {
                generatedAt: 100,
                sourceId: "hackernews",
                status: "success",
                itemCount,
                unfilteredItemCount: 1,
                since,
            },
            errors: [],
        };
        const filteredBatch = {
            ...batch,
            data: [data],
            meta: { ...batch.meta, itemCount, filters: { ...batch.meta.filters, since } },
        };
        expect(validateSourceItemsResponse(single, "hackernews", { since }).data.items).toHaveLength(itemCount);
        expect(validateSourceBatchResponse(filteredBatch, { since }).data[0].items).toHaveLength(itemCount);
    });

    it("rejects a mismatched bridge or single source identity and strips unknown fields", () => {
        expect(() => validateSourceResponse(source, "weibo")).toThrow();
        expect(() =>
            validateSourceItemsResponse(
                {
                    data: source,
                    meta: {
                        generatedAt: 100,
                        sourceId: "hackernews",
                        status: "success",
                        itemCount: 1,
                        unfilteredItemCount: 1,
                    },
                    errors: [],
                },
                "weibo"
            )
        ).toThrow();
        expect(validateSourceResponse({ ...source, privateField: "not persisted" })).toEqual(source);
    });
});
