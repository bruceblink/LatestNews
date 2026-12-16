import { columnIds } from "./types";

import type { CategoryShare, SourceActivity } from "./news-insights";

type CategoryRow = Pick<CategoryShare, "categoryId" | "categoryName" | "itemCount" | "sourceCount" | "ratio">;
type SourceRow = Pick<SourceActivity, "sourceId" | "sourceName" | "itemCount">;

function isCount(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isLabel(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0;
}

function isCategoryId(value: unknown): value is CategoryRow["categoryId"] {
    return value === "uncategorized" || columnIds.some((id) => id === value);
}

/**
 * The producer partitions all collected items by category and rounds each
 * ratio to two decimal places. Do not require the rounded ratios to sum to 1.
 * Resolved sources can include sources with no collected items.
 */
export function validateCategoryShares(value: unknown, itemCount: unknown, sourceCount: unknown) {
    if (!Array.isArray(value) || !isCount(itemCount) || !isCount(sourceCount)) return null;

    const items: CategoryRow[] = [];
    const seen = new Set<CategoryRow["categoryId"]>();
    let totalCount = 0;
    let activeSourceCount = 0;
    let previousCount = itemCount;

    for (const input of value) {
        if (!input || typeof input !== "object") return null;
        const {
            categoryId,
            categoryName,
            itemCount: count,
            sourceCount: sources,
            ratio,
        } = input as Record<string, unknown>;
        if (
            !isCategoryId(categoryId) ||
            seen.has(categoryId) ||
            !isLabel(categoryName) ||
            !isCount(count) ||
            count === 0 ||
            count > previousCount ||
            !isCount(sources) ||
            sources === 0 ||
            sources > count ||
            typeof ratio !== "number" ||
            ratio !== Math.round((count / itemCount) * 100) / 100
        ) {
            return null;
        }
        totalCount += count;
        activeSourceCount += sources;
        if (totalCount > itemCount || activeSourceCount > sourceCount) return null;

        seen.add(categoryId);
        previousCount = count;
        items.push({ categoryId, categoryName, itemCount: count, sourceCount: sources, ratio });
    }

    return totalCount === itemCount ? { items, totalCount } : null;
}

/**
 * The source list includes each active source exactly once and is sorted by
 * descending item count. Validate the whole list, even rows beyond the UI cap.
 * Source IDs may come from runtime extensions; do not require a static ID.
 */
export function validateSourceActivity(value: unknown, itemCount: unknown, sourceCount: unknown) {
    if (!Array.isArray(value) || !isCount(itemCount) || !isCount(sourceCount) || value.length > sourceCount) {
        return null;
    }

    const items: SourceRow[] = [];
    const seen = new Set<string>();
    let totalCount = 0;
    let previousCount = itemCount;

    for (const input of value) {
        if (!input || typeof input !== "object") return null;
        const { sourceId, sourceName, itemCount: count } = input as Record<string, unknown>;
        if (
            !isLabel(sourceId) ||
            sourceId !== sourceId.trim() ||
            seen.has(sourceId) ||
            (sourceName !== undefined && !isLabel(sourceName)) ||
            !isCount(count) ||
            count === 0 ||
            count > previousCount
        ) {
            return null;
        }
        totalCount += count;
        if (totalCount > itemCount) return null;

        seen.add(sourceId);
        previousCount = count;
        items.push({ sourceId: sourceId as SourceRow["sourceId"], sourceName, itemCount: count });
    }

    return totalCount === itemCount ? { items, totalCount, maxCount: items[0]?.itemCount ?? 0 } : null;
}
