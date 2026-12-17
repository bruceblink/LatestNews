import { columnIds } from "./types";
import { safeNewsUrl } from "./news-url-policy";

import type { SourceID } from "./types";

/** Fields required to render and bind the existing reading actions. */
export interface DisplayHotNews {
    id: string;
    rank: number;
    title: string;
    url: string;
    sourceId: SourceID;
    sourceName?: string;
    publishedAt?: unknown;
    score: number;
    itemCount: number;
    sources: SourceID[];
}

function isCount(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isNonnegativeNumber(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isLabel(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0;
}

function isId(value: unknown): value is string {
    return isLabel(value) && value === value.trim();
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function validCategoryId(value: unknown): value is string {
    return value === "uncategorized" || columnIds.some((id) => id === value);
}

function validCategoryDistribution(value: unknown, itemCount: number, sourceCount: number) {
    if (!Array.isArray(value)) return false;
    const seen = new Set<string>();
    let count = 0;
    let sources = 0;
    for (const input of value) {
        const row = asRecord(input);
        if (!row) return false;
        const { categoryId, categoryName, itemCount: items, sourceCount: coverage } = row;
        if (
            !validCategoryId(categoryId) ||
            seen.has(categoryId) ||
            !isLabel(categoryName) ||
            !isCount(items) ||
            items === 0 ||
            !isCount(coverage) ||
            coverage === 0 ||
            coverage > items
        )
            return false;
        seen.add(categoryId);
        count += items;
        sources += coverage;
        if (count > itemCount || sources > sourceCount) return false;
    }
    // Each member belongs to one category; all members and distinct sources
    // must be accounted for once in the producer's category distribution.
    return count === itemCount && sources === sourceCount;
}

function validSignals(value: unknown, itemCount: number, sourceCount: number) {
    const row = asRecord(value);
    if (!row) return false;
    const {
        sourceCoverage,
        duplicateCount,
        recencyScore,
        sourceWeight,
        categoryWeight,
        readPenalty,
        categoryDistribution,
        rankingReason,
    } = row;
    return (
        sourceCoverage === sourceCount &&
        duplicateCount === itemCount &&
        isNonnegativeNumber(recencyScore) &&
        recencyScore <= 1 &&
        isNonnegativeNumber(sourceWeight) &&
        isNonnegativeNumber(categoryWeight) &&
        (readPenalty === 0 || readPenalty === 20) &&
        isLabel(rankingReason) &&
        validCategoryDistribution(categoryDistribution, itemCount, sourceCount)
    );
}

function validateHotRow(
    value: unknown,
    expectedRank: number,
    totalItems: number,
    totalSources: number
): DisplayHotNews | null {
    const row = asRecord(value);
    if (!row) return null;
    const { id, rank, title, sourceId, sourceName, publishedAt, score, itemCount, sources, signals } = row;
    const url = safeNewsUrl(row.url);
    if (
        !isId(id) ||
        rank !== expectedRank ||
        !isLabel(title) ||
        !url ||
        !isId(sourceId) ||
        (sourceName !== undefined && typeof sourceName !== "string") ||
        !isNonnegativeNumber(score) ||
        !isCount(itemCount) ||
        itemCount === 0 ||
        itemCount > totalItems ||
        !Array.isArray(sources) ||
        !Array.from(sources).every(isId) ||
        new Set(sources).size !== sources.length ||
        !sources.includes(sourceId) ||
        sources.length > itemCount ||
        sources.length > totalSources ||
        !validSignals(signals, itemCount, sources.length)
    )
        return null;

    // Publication time has its own degradation path; do not discard a valid
    // article solely because a timestamp is unknown or malformed.
    return {
        id,
        rank,
        title,
        url,
        sourceId: sourceId as SourceID,
        sourceName: sourceName?.trim() ? sourceName : undefined,
        publishedAt,
        score,
        itemCount,
        sources: sources as SourceID[],
    };
}

/**
 * The ranked producer output is a limited subset of disjoint groups sorted
 * by nonincreasing score and assigned consecutive one-based ranks. Keep
 * original slots, never re-score/re-rank or promote an invisible row.
 */
export function validateHotRankings(value: unknown, itemCount: unknown, sourceCount: unknown) {
    if (!Array.isArray(value) || !isCount(itemCount) || !isCount(sourceCount)) return null;
    const ids = new Map<string, number>();
    for (const input of value) {
        const id = asRecord(input)?.id;
        if (isId(id)) ids.set(id, (ids.get(id) ?? 0) + 1);
    }
    const rows: Array<DisplayHotNews | null> = [];
    let total = 0;
    let previousScore = Infinity;
    const activeSources = new Set<SourceID>();
    for (const [index, input] of value.entries()) {
        const row = validateHotRow(input, index + 1, itemCount, sourceCount);
        if (!row || ids.get(row.id) !== 1) {
            rows.push(null);
            continue;
        }
        // Conflicting valid-row counts or scores cannot be attributed to a
        // particular row without guessing, so reject the ranking as a whole.
        total += row.itemCount;
        if (total > itemCount || row.score > previousScore) return null;
        previousScore = row.score;
        for (const source of row.sources) activeSources.add(source);
        if (activeSources.size > sourceCount) return null;
        rows.push(row);
    }
    return rows;
}
