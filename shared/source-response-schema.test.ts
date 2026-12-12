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
    items: [{ id: "one", title: "Article", url: "https://example.test/news" }],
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
