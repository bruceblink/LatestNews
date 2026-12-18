import { readFileSync } from "node:fs";

import type { NewsItem } from "../shared/types";

const dataSources = JSON.parse(readFileSync(new URL("../shared/sources.json", import.meta.url), "utf8")) as Record<
    string,
    { redirect?: string }
>;

type BatchRequest = { source?: string | string[]; sources?: string | string[]; since?: number; limit?: number };
type FixtureSource = { id: string; status: string; updatedTime: number; items: NewsItem[]; name?: string };

// Model the explicit request's complete source inventory. Other requested
// sources have no articles, rather than disappearing from the response.
export function completeBatchFixture(
    request: BatchRequest,
    data: FixtureSource[] = [],
    omittedSourceIds: string[] = [],
    errors: { sourceId: string; message: string }[] = []
) {
    const ids = [request.sources, request.source]
        .flatMap((value) => value ?? [])
        .map((id) => id.trim())
        .filter(Boolean);
    const selected = [
        ...new Set(ids.map((id) => (Object.hasOwn(dataSources, id) ? dataSources[id].redirect : undefined) ?? id)),
    ];
    const now = Date.now();
    const returned = new Set(data.map((source) => source.id));
    const results = [
        ...data,
        ...selected
            .filter((id) => !returned.has(id) && !omittedSourceIds.includes(id))
            .map((id) => ({
                id,
                status: "empty",
                updatedTime: now,
                items: [],
            })),
    ];
    const itemCount = results.reduce((sum, source) => sum + source.items.length, 0);
    return {
        data: results,
        meta: {
            generatedAt: now,
            requestedSourceCount: selected.length,
            resolvedSourceCount: results.length,
            partial: omittedSourceIds.length > 0 || errors.length > 0,
            omittedSourceIds,
            itemCount,
            unfilteredItemCount: itemCount,
            filters: {
                sourceIds: selected,
                columns: [],
                types: [],
                ...(request.since !== undefined ? { since: request.since } : {}),
                ...(request.limit !== undefined ? { limit: request.limit } : {}),
            },
        },
        errors,
    };
}
