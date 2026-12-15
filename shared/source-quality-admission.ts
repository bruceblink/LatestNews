import { isDeepStrictEqual } from "node:util";

import { defaultSourceQualityThresholds } from "./source-quality-policy";
import { createSourceQualityWindowReport } from "./source-quality-window";
import { matchesSourceQualityDeployment } from "./source-quality-deployment";
import { hasConsistentPublicationTimeCount, SOURCE_QUALITY_RESPONSE_CONTRACT_VERSION } from "./source-quality-sampling";

import type { SourceQualityDeployment } from "./source-quality-deployment";
import type { SourceQualitySampleRecord } from "./source-quality-sampling";
import type { SourceQualityAssessmentStatus } from "./source-quality-policy";
import type { SourceQualityWatchlistEntry } from "./source-quality-watchlist";

export const SOURCE_QUALITY_MIN_INTERVAL_MS = 15 * 60 * 1000;
const minimumFreshnessCoverage = defaultSourceQualityThresholds.minimumNonEmptyRate;

interface AdmissionOptions {
    deployment: SourceQualityDeployment;
    expectedSources: readonly SourceQualityWatchlistEntry[];
    generatedAt?: number;
    from?: number;
    to?: number;
}

/** Independent, fail-closed admission for one explicit deployment.
 * Historical/unpinned descriptive reports remain available but cannot authorize C5.
 */
export function createSourceQualityAdmissionReport(
    records: readonly SourceQualitySampleRecord[],
    options: AdmissionOptions
) {
    const { deployment, expectedSources } = options;
    if (!expectedSources.length) throw new Error("Acceptance requires an explicit nonempty watchlist.");
    const generatedAt = options.generatedAt ?? Date.now();
    const to = Math.min(options.to ?? generatedAt, generatedAt);
    const from = options.from ?? deployment.deployedAt;
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < deployment.deployedAt || from > to) {
        throw new Error("Invalid deployment acceptance window.");
    }
    const ids = new Set<string>(expectedSources.map((source) => source.id));
    const selected = records.filter(
        (record) =>
            record.origin === deployment.origin &&
            ids.has(record.sourceId) &&
            record.sampledAt >= from &&
            record.sampledAt <= to
    );
    const seen = new Map<string, SourceQualitySampleRecord>();
    const runs = new Map<string, NonNullable<SourceQualitySampleRecord["run"]>>();
    const admitted: SourceQualitySampleRecord[] = [];
    let duplicateCount = 0;
    let invalidCount = 0;
    for (const record of selected) {
        const { run, round } = record;
        if (!run || !round || !Number.isSafeInteger(round) || round < 1) {
            invalidCount++;
            continue;
        }
        const key = [run.id, round, record.sourceId].join("\u0000");
        const previous = seen.get(key);
        if (previous) {
            if (!isDeepStrictEqual(previous, record)) throw new Error("Conflicting duplicate sample evidence.");
            duplicateCount++;
            continue;
        }
        seen.set(key, record);
        const priorRun = runs.get(run.id);
        if (priorRun && !isDeepStrictEqual(priorRun, run)) throw new Error("Conflicting sampling run evidence.");
        runs.set(run.id, run);
        if (
            !matchesSourceQualityDeployment(run.deployment, deployment) ||
            !/^[a-f0-9]{40}$/.test(run.commit) ||
            run.workingTreeDirty ||
            run.responseContractVersion !== SOURCE_QUALITY_RESPONSE_CONTRACT_VERSION ||
            run.intervalMs < SOURCE_QUALITY_MIN_INTERVAL_MS ||
            run.startedAt < deployment.deployedAt ||
            !Number.isSafeInteger(record.durationMs) ||
            record.durationMs < 0 ||
            record.sampledAt - record.durationMs < run.startedAt ||
            record.kind !== expectedSources.find((source) => source.id === record.sourceId)?.kind ||
            !validFreshness(record) ||
            !hasConsistentPublicationTimeCount(record)
        ) {
            invalidCount++;
            continue;
        }
        admitted.push(record);
    }

    // Count every admitted attempt. Cache fallback may serve content, but a
    // degraded/stale response is not a healthy refresh for the strict gate.
    const normalized = admitted.map((record): SourceQualitySampleRecord =>
        healthy(record)
            ? record
            : {
                  ...record,
                  status: "error",
                  itemCount: 0,
                  publishedItemCount: undefined,
                  newestPublishedAt: undefined,
                  freshnessMs: undefined,
              }
    );
    const summary = createSourceQualityWindowReport(normalized, {
        expectedSources,
        generatedAt,
        origin: deployment.origin,
        from,
        to,
    });
    const sources = summary.sources.map((source) => {
        const attempts = admitted
            .filter((record) => record.sourceId === source.sourceId)
            .sort((a, b) => a.sampledAt - a.durationMs - (b.sampledAt - b.durationMs));
        let tooCloseCount = 0;
        for (let i = 1; i < attempts.length; i++) {
            const previous = attempts[i - 1]!;
            const current = attempts[i]!;
            const previousStart = previous.sampledAt - previous.durationMs;
            const currentStart = current.sampledAt - current.durationMs;
            if (currentStart - previousStart < SOURCE_QUALITY_MIN_INTERVAL_MS || currentStart < previous.sampledAt) {
                tooCloseCount++;
            }
        }
        const timestamped = attempts.filter(
            (record) => healthy(record) && record.itemCount > 0 && record.freshnessMs !== undefined
        ).length;
        const freshnessCoverage = attempts.length ? timestamped / attempts.length : 0;
        const reasons = [...source.assessment.reasons];
        if (tooCloseCount) reasons.push("Sampling attempts overlap or violate the 15-minute minimum.");
        if (freshnessCoverage < minimumFreshnessCoverage)
            reasons.push("Insufficient verified publication-time coverage.");
        const status: SourceQualityAssessmentStatus = tooCloseCount
            ? "needs-attention"
            : source.assessment.status === "insufficient-data"
              ? "insufficient-data"
              : reasons.length
                ? "needs-attention"
                : "passing";
        return {
            ...source,
            assessment: { status, reasons },
            timestampedSampleCount: timestamped,
            freshnessCoverage,
            tooCloseCount,
            status,
            reasons,
        };
    });
    const status =
        invalidCount || sources.some((source) => source.status === "needs-attention")
            ? "blocked"
            : sources.some((source) => source.status === "insufficient-data")
              ? "insufficient-data"
              : "eligible-for-review";
    return {
        status,
        deployment,
        window: { from, to },
        selectedCount: selected.length,
        excludedCount: records.length - selected.length,
        admittedCount: admitted.length,
        duplicateCount,
        invalidCount,
        minimumIntervalMs: SOURCE_QUALITY_MIN_INTERVAL_MS,
        minimumFreshnessCoverage,
        sources,
    };
}

function healthy(record: SourceQualitySampleRecord) {
    return record.status === "success" || record.status === "cache" || record.status === "empty";
}

function validFreshness(record: SourceQualitySampleRecord) {
    const { newestPublishedAt, freshnessMs, itemCount, status } = record;
    const hasItems = itemCount > 0;
    if (!Number.isSafeInteger(itemCount) || itemCount < 0 || itemCount > 30) return false;
    if (
        (healthy(record) || status === "degraded-cache" || status === "stale-cache") &&
        (record.httpStatus === undefined || record.httpStatus < 200 || record.httpStatus >= 300)
    )
        return false;
    if (
        status === "http-error" &&
        (record.httpStatus === undefined || (record.httpStatus >= 200 && record.httpStatus < 300))
    )
        return false;
    if (
        (status === "empty" || status === "http-error" || status === "invalid-response" || status === "error") &&
        hasItems
    ) {
        return false;
    }
    if (newestPublishedAt === undefined || freshnessMs === undefined) {
        return newestPublishedAt === undefined && freshnessMs === undefined;
    }
    return (
        hasItems &&
        Number.isSafeInteger(newestPublishedAt) &&
        newestPublishedAt > 0 &&
        newestPublishedAt <= record.sampledAt &&
        freshnessMs === record.sampledAt - newestPublishedAt
    );
}
