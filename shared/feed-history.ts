import type { SourceBatchResponse } from "./source-api";

/** 合并同一筛选窗口的历史来源数据，并让来源状态和条目计数对应最终数据。 */
export function mergeSourceBatchHistory(
    response: SourceBatchResponse,
    historical?: SourceBatchResponse
): SourceBatchResponse {
    if (!historical) return response;

    const available = new Map(response.data.map((source) => [source.id, source]));
    const recoverable = new Set([
        ...response.meta.omittedSourceIds,
        ...response.errors.flatMap((error) => (error.sourceId ? [error.sourceId] : [])),
    ]);
    let restored = false;

    for (const source of historical.data) {
        if (!recoverable.has(source.id) || !source.items.length || available.has(source.id)) continue;
        available.set(source.id, { ...source, status: "stale-cache" });
        restored = true;
    }
    if (!restored) return response;

    const requestedSourceIds = response.meta.filters?.sourceIds ?? [
        ...response.data.map((source) => source.id),
        ...response.meta.omittedSourceIds,
    ];
    const data = [...available.values()].sort(
        (left, right) =>
            requestedSourceIds.indexOf(left.id) - requestedSourceIds.indexOf(right.id) ||
            left.id.localeCompare(right.id)
    );
    const itemCount = data.reduce((sum, source) => sum + source.items.length, 0);
    const omittedSourceIds = requestedSourceIds.filter((sourceId) => !available.has(sourceId));

    return {
        ...response,
        data,
        meta: {
            ...response.meta,
            resolvedSourceCount: data.length,
            itemCount,
            unfilteredItemCount: itemCount,
            partial: response.meta.partial || response.errors.length > 0 || omittedSourceIds.length > 0 || restored,
            omittedSourceIds,
        },
    };
}
