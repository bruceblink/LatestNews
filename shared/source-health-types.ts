import type { SourceID } from "@shared/types";
import type { SourceAdapterKind } from "@shared/source-adapter";

export type SourceHealthStatus = "idle" | "healthy" | "failing";

export interface SourceHealthEvent {
    status: Exclude<SourceHealthStatus, "idle">;
    occurredAt: number;
    durationMs: number;
    itemCount?: number;
    errorMessage?: string;
}

/** Cumulative source-quality counters for the current service sampling window. */
export interface SourceHealthQuality {
    rawItemCount: number;
    truncatedItemCount?: number;
    validItemCount: number;
    invalidItemCount: number;
    duplicateItemCount: number;
    publishedItemCount: number;
    emptyResultCount: number;
    firstSampleAt?: number;
    lastEmptyReason?: string;
    lastNewestPublishedAt?: number;
    lastFreshnessMs?: number;
}

export interface SourceHealthSnapshot {
    id: SourceID;
    name: string;
    adapterKind?: SourceAdapterKind;
    status: SourceHealthStatus;
    successCount: number;
    errorCount: number;
    consecutiveFailures: number;
    cacheDegraded: boolean;
    lastDurationMs?: number;
    lastSuccessAt?: number;
    lastErrorAt?: number;
    lastErrorMessage?: string;
    lastItemCount?: number;
    quality?: SourceHealthQuality;
    recentEvents: SourceHealthEvent[];
}

export interface SourceHealthSummary {
    /** Counters describe the current runtime instance, not durable cross-instance totals. */
    sampleScope?: "instance";
    updatedAt: number;
    total: number;
    healthy: number;
    failing: number;
    idle: number;
    cacheDegraded: number;
    sampleWindowStartedAt?: number;
    sources: SourceHealthSnapshot[];
}
