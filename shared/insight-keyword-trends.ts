import { articleMilliseconds } from "./article-time";
import { createUpdateFrequency } from "./news-insights";
import { validateKeywordTrend, validateInsightTimeBuckets } from "./insight-time-series";

import type { InsightTimeBucket, InsightTrendWindow } from "./news-insights";

interface KeywordSnapshot {
    generatedAt: unknown;
    itemCount: unknown;
    sourceCount: unknown;
    trendWindow: InsightTrendWindow;
}

interface DisplayKeywordTrend {
    term: string | undefined;
    series: ReturnType<typeof validateKeywordTrend>;
}

function isCount(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function termOf(value: unknown): string | undefined {
    const term = asRecord(value)?.term;
    return typeof term === "string" && term.length > 0 && term === term.trim() ? term : undefined;
}

function sameGrid(buckets: InsightTimeBucket[], expected: InsightTimeBucket[]) {
    return (
        buckets.length === expected.length &&
        buckets.every(
            (bucket, index) => bucket.startAt === expected[index].startAt && bucket.endAt === expected[index].endAt
        )
    );
}

/**
 * Keywords overlap: one article may contribute to several different terms.
 * Validate each series against the producer's actual window and individual
 * snapshot bounds; never sum across keywords. Preserve slots and valid ties.
 */
export function validateKeywordTrends(value: unknown, snapshot: KeywordSnapshot, updateFrequency: unknown) {
    if (!Array.isArray(value)) return null;
    if (!value.length) return [];
    const { itemCount, sourceCount, trendWindow } = snapshot;
    const generatedAt = articleMilliseconds(snapshot.generatedAt);
    if (generatedAt === null || !isCount(itemCount) || !isCount(sourceCount)) return null;

    // Use the existing producer to obtain the exact Beijing-time grid, not
    // the currently selected filter or the browser's local clock.
    const expected = validateInsightTimeBuckets(createUpdateFrequency([], { generatedAt, trendWindow }));
    if (!expected || !expected.buckets.length) return null;

    const frequency = validateInsightTimeBuckets(updateFrequency);
    const reference =
        frequency &&
        sameGrid(frequency.buckets, expected.buckets) &&
        frequency.totalCount <= itemCount &&
        frequency.maxSourceCount <= sourceCount
            ? frequency.buckets
            : undefined;

    const occurrences = new Map<string, number>();
    for (const input of value) {
        const term = termOf(input);
        if (term !== undefined) occurrences.set(term, (occurrences.get(term) ?? 0) + 1);
    }

    const rows: DisplayKeywordTrend[] = [];
    let previous: NonNullable<DisplayKeywordTrend["series"]> | undefined;
    for (const input of value) {
        const term = termOf(input);
        if (term === undefined || occurrences.get(term) !== 1) {
            rows.push({ term: undefined, series: null });
            continue;
        }
        const series = validateKeywordTrend(input);
        if (
            !series ||
            series.totalCount === 0 ||
            series.totalCount > itemCount ||
            series.sourceCount > sourceCount ||
            !sameGrid(series.buckets, expected.buckets) ||
            (reference &&
                series.buckets.some(
                    (bucket, index) =>
                        bucket.itemCount > reference[index].itemCount ||
                        bucket.sourceCount > reference[index].sourceCount
                ))
        ) {
            rows.push({ term, series: null });
            continue;
        }
        // The producer sorts by count, then distinct source count. Further
        // tie-breakers use publication time and locale; do not infer those.
        if (
            previous &&
            (series.totalCount > previous.totalCount ||
                (series.totalCount === previous.totalCount && series.sourceCount > previous.sourceCount))
        )
            return null;
        previous = series;
        rows.push({ term, series });
    }
    return rows;
}
