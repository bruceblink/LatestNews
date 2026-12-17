import { articleMilliseconds } from "./article-time";

import type { SourceHealthSummary, SourceHealthSnapshot } from "./source-health-types";

function record(value: unknown): Record<string, unknown> | undefined {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function isCount(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isNonnegativeNumber(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function optional(value: unknown, predicate: (value: unknown) => boolean) {
    return value === undefined || predicate(value);
}

function isString(value: unknown): value is string {
    return typeof value === "string";
}

function isTimestamp(value: unknown) {
    return articleMilliseconds(value) !== null;
}

function validQuality(value: unknown) {
    const quality = record(value);
    if (!quality) return false;
    const {
        rawItemCount,
        truncatedItemCount = 0,
        validItemCount,
        invalidItemCount,
        duplicateItemCount,
        publishedItemCount,
        emptyResultCount,
        firstSampleAt,
        lastEmptyReason,
        lastNewestPublishedAt,
        lastFreshnessMs,
    } = quality;
    // The normalization pass accounts for inspected, duplicate, invalid and
    // truncated input separately. Published items are a subset of valid items.
    return (
        isCount(rawItemCount) &&
        isCount(truncatedItemCount) &&
        isCount(validItemCount) &&
        isCount(invalidItemCount) &&
        isCount(duplicateItemCount) &&
        isCount(publishedItemCount) &&
        isCount(emptyResultCount) &&
        validItemCount + invalidItemCount + duplicateItemCount + truncatedItemCount === rawItemCount &&
        publishedItemCount <= validItemCount &&
        optional(firstSampleAt, isTimestamp) &&
        optional(lastNewestPublishedAt, isTimestamp) &&
        optional(lastEmptyReason, isString) &&
        optional(lastFreshnessMs, isNonnegativeNumber)
    );
}

function validEvent(input: unknown) {
    const event = record(input);
    return Boolean(
        event &&
        (event.status === "healthy" || event.status === "failing") &&
        isTimestamp(event.occurredAt) &&
        isNonnegativeNumber(event.durationMs) &&
        optional(event.itemCount, isCount) &&
        optional(event.errorMessage, isString)
    );
}

function validSource(input: unknown): input is SourceHealthSnapshot {
    const source = record(input);
    if (!source) return false;
    const { id, name, status, adapterKind, successCount, errorCount, consecutiveFailures, cacheDegraded } = source;
    if (
        !isString(id) ||
        !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(id) ||
        !isString(name) ||
        !name.trim() ||
        (status !== "healthy" && status !== "failing" && status !== "idle") ||
        !optional(adapterKind, (kind) => kind === "legacy" || kind === "plugin" || kind === "configured") ||
        !isCount(successCount) ||
        !isCount(errorCount) ||
        !isCount(consecutiveFailures) ||
        !Number.isSafeInteger(successCount + errorCount) ||
        consecutiveFailures > errorCount ||
        typeof cacheDegraded !== "boolean"
    )
        return false;
    if (
        (status === "idle" && (successCount !== 0 || errorCount !== 0)) ||
        (status === "healthy" && (successCount === 0 || consecutiveFailures !== 0)) ||
        (status === "failing" && consecutiveFailures === 0)
    )
        return false;

    return (
        optional(source.lastDurationMs, isNonnegativeNumber) &&
        optional(source.lastSuccessAt, isTimestamp) &&
        optional(source.lastErrorAt, isTimestamp) &&
        optional(source.lastErrorMessage, isString) &&
        optional(source.lastItemCount, isCount) &&
        optional(source.quality, validQuality) &&
        Array.isArray(source.recentEvents) &&
        Array.from(source.recentEvents).every(validEvent)
    );
}

/**
 * A full snapshot is one atomic set of source identities and totals. A
 * contradictory row cannot be dropped without inventing different totals.
 * Cache degradation is orthogonal to the three status counts. Keep the
 * producer's order, dynamic IDs, and independent unknown summary timestamp.
 */
export function validateSourceHealthSummary(value: unknown): SourceHealthSummary | null {
    const summary = record(value);
    if (!summary) return null;
    const { updatedAt, total, healthy, failing, idle, cacheDegraded, sampleScope, sampleWindowStartedAt, sources } =
        summary;
    if (
        typeof updatedAt !== "number" ||
        !Number.isFinite(updatedAt) ||
        !isCount(total) ||
        !isCount(healthy) ||
        !isCount(failing) ||
        !isCount(idle) ||
        !isCount(cacheDegraded) ||
        !optional(sampleScope, (scope) => scope === "instance") ||
        !optional(sampleWindowStartedAt, isTimestamp) ||
        !Array.isArray(sources) ||
        sources.length !== total
    )
        return null;

    const ids = new Set<string>();
    const counts = { healthy: 0, failing: 0, idle: 0, cacheDegraded: 0 };
    for (const source of sources) {
        if (!validSource(source) || ids.has(source.id)) return null;
        ids.add(source.id);
        counts[source.status] += 1;
        if (source.cacheDegraded) counts.cacheDegraded += 1;
    }
    return healthy === counts.healthy &&
        failing === counts.failing &&
        idle === counts.idle &&
        cacheDegraded === counts.cacheDegraded
        ? (value as SourceHealthSummary)
        : null;
}

/** The shared client requests the complete, unfiltered HTTP health response. */
export function validateSourceHealthResponse(value: unknown): SourceHealthSummary | null {
    const envelope = record(value);
    const meta = record(envelope?.meta);
    if (
        !envelope ||
        !meta ||
        !Array.isArray(envelope.data) ||
        !Array.isArray(envelope.errors) ||
        envelope.errors.length
    ) {
        return null;
    }
    if (meta.returnedSourceCount !== undefined && meta.returnedSourceCount !== envelope.data.length) return null;
    if (meta.filters !== undefined) {
        const filters = record(meta.filters);
        if (
            !filters ||
            filters.status !== "all" ||
            filters.adapterKind !== "all" ||
            filters.keyword !== undefined ||
            filters.limit !== undefined
        )
            return null;
    }
    return validateSourceHealthSummary({
        sources: envelope.data,
        updatedAt: meta.generatedAt,
        total: meta.totalSourceCount,
        healthy: meta.healthyCount,
        failing: meta.failingCount,
        idle: meta.idleCount,
        cacheDegraded: meta.cacheDegradedCount,
        ...(meta.sampleScope !== undefined ? { sampleScope: meta.sampleScope } : {}),
        sampleWindowStartedAt: meta.sampleWindowStartedAt,
    });
}
