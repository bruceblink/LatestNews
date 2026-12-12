import { it, expect, describe } from "vitest";

import { mergeSourceBatchHistory } from "../shared/feed-history";

import type { SourceID } from "../shared/types";
import type { SourceBatchResponse } from "../shared/source-api";

const NOW = Date.parse("2026-07-05T08:00:00.000Z");

function response(
    data: SourceBatchResponse["data"],
    options: Partial<SourceBatchResponse["meta"]> = {},
    errors: SourceBatchResponse["errors"] = []
): SourceBatchResponse {
    const requested = (options.filters?.sourceIds ?? data.map((source) => source.id)) as SourceID[];
    const itemCount = data.reduce((sum, itemSource) => sum + itemSource.items.length, 0);
    return {
        data,
        meta: {
            generatedAt: NOW,
            requestedSourceCount: requested.length,
            resolvedSourceCount: data.length,
            partial: false,
            omittedSourceIds: [],
            itemCount,
            unfilteredItemCount: itemCount,
            filters: { sourceIds: requested, columns: [], types: [] },
            ...options,
        },
        errors,
    };
}

function createSource(id: SourceID, status: "success" | "empty" | "stale-cache", title?: string) {
    return {
        id,
        name: id,
        status,
        updatedTime: NOW,
        items: title ? [{ id: `${id}-item`, title, url: `https://example.com/${id}` }] : [],
    } as const;
}

describe("feed history merge", () => {
    it("restores only omitted sources and recomputes final metadata", () => {
        const current = response([createSource("weibo", "success", "Current")], {
            requestedSourceCount: 2,
            resolvedSourceCount: 1,
            partial: true,
            omittedSourceIds: ["ithome" as SourceID],
            filters: { sourceIds: ["weibo", "ithome"] as SourceID[], columns: [], types: [] },
        });
        const historical = response(
            [createSource("weibo", "success", "Old current"), createSource("ithome", "success", "Old IT Home")],
            {
                requestedSourceCount: 2,
                filters: { sourceIds: ["weibo", "ithome"] as SourceID[], columns: [], types: [] },
            }
        );

        const merged = mergeSourceBatchHistory(current, historical);
        expect(merged.data.map((item) => item.id)).toEqual(["weibo", "ithome"]);
        expect(merged.data[1]).toMatchObject({ status: "stale-cache", items: [{ title: "Old IT Home" }] });
        expect(merged.meta).toMatchObject({
            resolvedSourceCount: 2,
            itemCount: 2,
            unfilteredItemCount: 2,
            partial: true,
            omittedSourceIds: [],
        });
        expect(merged.errors).toEqual([]);
    });

    it("keeps a current empty result instead of replacing it with history", () => {
        const current = response([createSource("weibo", "empty")], {
            filters: { sourceIds: ["weibo"] as SourceID[], columns: [], types: [] },
        });
        const historical = response([createSource("weibo", "success", "Old article")], {
            filters: { sourceIds: ["weibo"] as SourceID[], columns: [], types: [] },
        });

        expect(mergeSourceBatchHistory(current, historical)).toEqual(current);
    });

    it("keeps source errors while restoring historical data", () => {
        const current = response(
            [],
            {
                requestedSourceCount: 1,
                resolvedSourceCount: 0,
                partial: true,
                omittedSourceIds: ["weibo" as SourceID],
                filters: { sourceIds: ["weibo"] as SourceID[], columns: [], types: [] },
            },
            [{ sourceId: "weibo", message: "collection failed" }]
        );
        const historical = response([createSource("weibo", "success", "Old article")], {
            filters: { sourceIds: ["weibo"] as SourceID[], columns: [], types: [] },
        });

        const merged = mergeSourceBatchHistory(current, historical);
        expect(merged.data[0].status).toBe("stale-cache");
        expect(merged.errors).toEqual([{ sourceId: "weibo", message: "collection failed" }]);
        expect(merged.meta.partial).toBe(true);
    });
});
