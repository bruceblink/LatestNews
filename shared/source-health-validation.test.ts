import { it, expect, describe } from "vitest";

import { createDynamicSourceId } from "./dynamic-source-id";
import { createSourceHealthSourcesResponse } from "./source-health-api";
import { validateSourceHealthSummary, validateSourceHealthResponse } from "./source-health-validation";

import type { SourceHealthSummary, SourceHealthSnapshot } from "./source-health-types";

const now = Date.UTC(2026, 11, 17);
const source: SourceHealthSnapshot = {
    id: "hackernews",
    name: "Hacker News",
    status: "failing",
    adapterKind: "plugin",
    successCount: 2,
    errorCount: 3,
    consecutiveFailures: 2,
    cacheDegraded: true,
    lastDurationMs: 12.5,
    lastSuccessAt: now - 1000,
    lastErrorAt: now,
    lastErrorMessage: "failed",
    lastItemCount: 1,
    recentEvents: [{ status: "failing", occurredAt: now, durationMs: 12.5 }],
    quality: {
        rawItemCount: 10,
        truncatedItemCount: 2,
        validItemCount: 5,
        invalidItemCount: 1,
        duplicateItemCount: 2,
        publishedItemCount: 3,
        emptyResultCount: 0,
        firstSampleAt: now - 5000,
        lastNewestPublishedAt: now - 2000,
        lastFreshnessMs: 2000,
    },
};
const idle: SourceHealthSnapshot = {
    id: "weibo",
    name: "微博",
    status: "idle",
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    cacheDegraded: false,
    recentEvents: [],
    lastSuccessAt: now - 1000,
    lastItemCount: 5,
};
const healthy: SourceHealthSnapshot = {
    id: createDynamicSourceId("org.latestnews.example", "channel"),
    name: "Runtime extension",
    status: "healthy",
    successCount: 1,
    errorCount: 0,
    consecutiveFailures: 0,
    cacheDegraded: false,
    recentEvents: [],
};
const summary: SourceHealthSummary = {
    updatedAt: now,
    total: 3,
    healthy: 1,
    failing: 1,
    idle: 1,
    cacheDegraded: 1,
    sampleScope: "instance",
    sampleWindowStartedAt: now - 5000,
    sources: [source, idle, healthy],
};

describe("complete source health snapshot validation", () => {
    it("accepts valid snapshots, dynamic IDs, cached unsampled rows and overlapping degradation", () => {
        expect(validateSourceHealthSummary(summary)).toEqual(summary);
        const envelope = createSourceHealthSourcesResponse(summary);
        expect(validateSourceHealthResponse(envelope)).toEqual({ ...summary, sources: envelope.data });
        const empty = { updatedAt: now, total: 0, healthy: 0, failing: 0, idle: 0, cacheDegraded: 0, sources: [] };
        expect(validateSourceHealthSummary(empty)).toEqual(empty);
    });

    it("preserves independent unknown snapshot time without inventing an actual time", () => {
        const unknown = { ...summary, updatedAt: 8_640_000_000_000_001 };
        expect(validateSourceHealthSummary(unknown)).toEqual(unknown);
    });

    it.each(
        [
            null,
            {},
            { ...summary, sources: null },
            { ...summary, sources: {} },
            { ...summary, sources: [source, idle, { ...healthy, id: source.id }] },
            { ...summary, total: 4 },
            { ...summary, healthy: 2, idle: 0 },
            { ...summary, cacheDegraded: 0 },
            { ...summary, failing: -1 },
            { ...summary, healthy: 1.2 },
            { ...summary, total: Infinity },
            { ...summary, updatedAt: "now" },
            { ...summary, updatedAt: NaN },
            { ...summary, sampleScope: "global" },
            { ...summary, sampleWindowStartedAt: -1 },
        ].map((value) => [value])
    )("rejects inconsistent summary %#", (value) => {
        expect(validateSourceHealthSummary(value)).toBeNull();
    });

    it.each(
        [
            null,
            [],
            { ...source, id: "" },
            { ...source, id: "a/b" },
            { ...source, name: {} },
            { ...source, name: " " },
            { ...source, status: "unknown" },
            { ...source, adapterKind: "unknown" },
            { ...source, cacheDegraded: "true" },
            { ...source, successCount: -1 },
            { ...source, errorCount: 1.5 },
            { ...source, consecutiveFailures: 4 },
            { ...source, consecutiveFailures: 0 },
            { ...source, successCount: Number.MAX_SAFE_INTEGER },
            { ...source, lastDurationMs: Infinity },
            { ...source, lastItemCount: -1 },
            { ...source, lastSuccessAt: -1 },
            { ...source, lastErrorMessage: [] },
            { ...source, recentEvents: {} },
            { ...source, recentEvents: [null] },
            { ...source, recentEvents: [{ status: "idle", occurredAt: now, durationMs: 1 }] },
            { ...source, recentEvents: [{ status: "healthy", occurredAt: now, durationMs: -1 }] },
            { ...source, recentEvents: [{ status: "healthy", occurredAt: 8_640_000_000_000_001, durationMs: 1 }] },
            { ...source, quality: {} },
            { ...source, quality: { ...source.quality, rawItemCount: 9 } },
            { ...source, quality: { ...source.quality, publishedItemCount: 6 } },
            { ...source, quality: { ...source.quality, truncatedItemCount: -1 } },
            { ...source, quality: { ...source.quality, lastFreshnessMs: -1 } },
        ].map((value) => [value])
    )("does not admit malformed row %#", (value) => {
        expect(validateSourceHealthSummary({ ...summary, sources: [value, idle, healthy] })).toBeNull();
    });

    it("rejects contradictory transport metadata, partial results, and nonempty error arrays", () => {
        const envelope = createSourceHealthSourcesResponse(summary);
        for (const value of [
            null,
            { data: [], errors: [] },
            { ...envelope, meta: { ...envelope.meta, returnedSourceCount: 2 } },
            { ...envelope, data: envelope.data.slice(0, 2) },
            { ...envelope, errors: [{ message: "error" }] },
            { ...envelope, meta: { ...envelope.meta, filters: { status: "failing", adapterKind: "all" } } },
        ])
            expect(validateSourceHealthResponse(value)).toBeNull();
    });

    it("supports older unfiltered envelopes without optional returned count, filters or scope", () => {
        const envelope = createSourceHealthSourcesResponse(summary);
        const meta = { ...envelope.meta, filters: undefined, returnedSourceCount: undefined, sampleScope: undefined };
        expect(validateSourceHealthResponse({ ...envelope, meta })).toMatchObject({
            total: 3,
            healthy: 1,
            failing: 1,
            idle: 1,
            cacheDegraded: 1,
        });
    });
});
