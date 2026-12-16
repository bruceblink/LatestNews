import { articleMilliseconds } from "./article-time";

import type { InsightTimeBucket } from "./news-insights";

function isCount(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Validate a complete series before showing any totals or bars. The producer
 * emits equal-width, contiguous, ordered, half-open buckets, including zero
 * buckets. Do not sort, fill gaps, drop bad buckets, or guess missing counts.
 */
export function validateInsightTimeBuckets(value: unknown) {
    if (!Array.isArray(value)) return null;
    const buckets: InsightTimeBucket[] = [];
    let totalCount = 0;
    let maxCount = 0;
    let maxSourceCount = 0;
    let sourceCountSum = 0;
    let previousEnd: number | undefined;
    let width: number | undefined;

    for (const input of value) {
        if (!input || typeof input !== "object") return null;
        const { startAt, endAt, itemCount, sourceCount } = input as Record<string, unknown>;
        const start = articleMilliseconds(startAt);
        const end = articleMilliseconds(endAt);
        if (
            start === null ||
            end === null ||
            start >= end ||
            (previousEnd !== undefined && start !== previousEnd) ||
            (width !== undefined && end - start !== width) ||
            !isCount(itemCount) ||
            !isCount(sourceCount) ||
            sourceCount > itemCount ||
            (itemCount > 0 && sourceCount === 0)
        ) {
            return null;
        }

        totalCount += itemCount;
        if (!Number.isSafeInteger(totalCount)) return null;
        maxCount = Math.max(maxCount, itemCount);
        maxSourceCount = Math.max(maxSourceCount, sourceCount);
        sourceCountSum += sourceCount;
        width = end - start;
        previousEnd = end;
        buckets.push({ startAt: start, endAt: end, itemCount, sourceCount });
    }

    return { buckets, totalCount, maxCount, maxSourceCount, sourceCountSum };
}

/** A keyword's displayed count and distinct sources must agree with its bins. */
export function validateKeywordTrend(value: unknown) {
    if (!value || typeof value !== "object") return null;
    const { buckets, totalCount, sourceCount } = value as Record<string, unknown>;
    const series = validateInsightTimeBuckets(buckets);
    if (
        !series ||
        totalCount !== series.totalCount ||
        !isCount(sourceCount) ||
        sourceCount < series.maxSourceCount ||
        sourceCount > series.sourceCountSum
    ) {
        return null;
    }
    return { ...series, sourceCount };
}
