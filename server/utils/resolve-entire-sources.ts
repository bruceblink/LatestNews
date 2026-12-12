import type { SourceID, SourceResponse } from "@shared/types";
import type { SourceApiError, EntireSourcesResponse } from "@shared/source-api";

import { TTL } from "@shared/consts";
import dataSources from "@shared/data-sources";
import { describeSourceError } from "@shared/source-error";
import { getCachedSourceResponseStatus, getFetchedSourceResponseStatus } from "@shared/source-response-status";

import { isCancellationError } from "./source-engine";
import { sourceReadTimeoutMs } from "./resolve-source-response";

const cachedBatchGraceMs = 200;

interface CacheEntry {
    id: SourceID;
    items: SourceResponse["items"];
    updated: number;
}

interface ResolveEntireSourcesOptions {
    sourceIds: SourceID[];
    cacheEntries: CacheEntry[];
    signal?: AbortSignal;
    fetchMissing: (id: SourceID, signal?: AbortSignal) => Promise<SourceResponse["items"]>;
    saveCache: (id: SourceID, items: SourceResponse["items"]) => Promise<void>;
    now: number;
    batchTimeoutMs?: number;
    preferCached?: boolean;
    latest?: boolean;
    background?: (pending: Promise<unknown>) => void;
    onFetchError?: (error: unknown, id: SourceID) => void;
    onCacheError?: (error: unknown, id: SourceID) => void;
}

interface ResolveEntireSourcesWithDiagnosticsOptions extends ResolveEntireSourcesOptions {
    invalidSourceIds?: string[];
}

export async function resolveEntireSources({
    sourceIds,
    cacheEntries,
    signal,
    fetchMissing,
    saveCache,
    now,
    batchTimeoutMs = sourceReadTimeoutMs,
    preferCached = false,
    latest = false,
    background,
    onFetchError,
    onCacheError,
}: ResolveEntireSourcesOptions): Promise<SourceResponse[]> {
    const cachedResponses = new Map<SourceID, SourceResponse>();

    for (const cache of cacheEntries) {
        cachedResponses.set(cache.id, {
            status: getCachedSourceResponseStatus({
                cacheUpdatedAt: cache.updated,
                now,
                ttl: TTL,
            }),
            id: cache.id,
            name: dataSources[cache.id].name,
            items: cache.items,
            updatedTime: cache.updated,
        });
    }

    const missingIds = sourceIds.filter((id) => !cachedResponses.has(id));
    const refreshIds = latest
        ? sourceIds.filter((id) => cachedResponses.has(id))
        : preferCached && background
          ? sourceIds.filter((id) => cachedResponses.get(id)?.status === "stale-cache")
          : [];
    const fetchIds = [...new Set([...missingIds, ...refreshIds])];
    if (fetchIds.length) {
        if (!Number.isFinite(batchTimeoutMs) || batchTimeoutMs < 1) {
            throw new RangeError("batchTimeoutMs must be a positive number.");
        }
        // Warm interactive reads let fast sources join the response without waiting on the slowest one.
        const limitedByCache =
            !latest &&
            preferCached &&
            background !== undefined &&
            batchTimeoutMs > cachedBatchGraceMs &&
            cacheEntries.some(({ items }) => items.length > 0);
        const waitMs = limitedByCache ? Math.min(batchTimeoutMs, cachedBatchGraceMs) : batchTimeoutMs;
        const states = new Map<SourceID, FetchState>();
        // All foreground reads in this batch leave together on disconnect. The
        // response deadline detaches that listener when cache work is retained.
        const controller = new AbortController();
        const onAbort = () => controller.abort();
        signal?.addEventListener("abort", onAbort, { once: true });
        if (signal?.aborted) controller.abort();
        const tasks = fetchIds.map((id) =>
            (async () => {
                // Each source listens on its own signal, even for a large batch.
                const items = (await fetchMissing(id, AbortSignal.any([controller.signal]))).slice(0, 30);
                controller.signal.throwIfAborted();
                if (items.length) {
                    const write = saveCache(id, items).catch((error: unknown) => onCacheError?.(error, id));
                    if (background) background(write);
                    else await write;
                }
                return {
                    status: getFetchedSourceResponseStatus(items.length),
                    id,
                    name: dataSources[id].name,
                    items,
                    updatedTime: now,
                } satisfies SourceResponse;
            })().then(
                (value) => states.set(value.id, { status: "fulfilled", value }),
                (reason) => states.set(id, { status: "rejected", reason })
            )
        );

        let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<void>((resolve) => {
            timeoutTimer = setTimeout(resolve, waitMs);
        });
        const pending = Promise.allSettled(tasks);
        try {
            await Promise.race([pending, timeout]);
        } finally {
            if (timeoutTimer) clearTimeout(timeoutTimer);
            signal?.removeEventListener("abort", onAbort);
        }
        if (states.size < fetchIds.length) {
            if (background) background(pending);
            else controller.abort();
        }

        for (const id of fetchIds) {
            const state = states.get(id);
            if (!state) {
                // A source still collecting for the cache is pending.
                if ((!background || latest) && !signal?.aborted)
                    onFetchError?.(new SourceBatchTimeoutError(waitMs), id);
            } else if (state.status === "fulfilled") {
                cachedResponses.set(state.value.id, state.value);
            } else if (!signal?.aborted && !isCancellationError(state.reason)) {
                onFetchError?.(state.reason, id);
            }
        }
    }

    return sourceIds
        .map((id) => cachedResponses.get(id))
        .filter((response): response is SourceResponse => Boolean(response));
}

type FetchState = { status: "fulfilled"; value: SourceResponse } | { status: "rejected"; reason: unknown };

class SourceBatchTimeoutError extends Error {
    readonly code = "BATCH_TIMEOUT" as const;

    constructor(timeoutMs: number) {
        super(`Source batch exceeded its ${timeoutMs} ms wait limit.`);
        this.name = "SourceBatchTimeoutError";
    }
}

export async function resolveEntireSourcesWithDiagnostics({
    invalidSourceIds = [],
    onFetchError,
    ...options
}: ResolveEntireSourcesWithDiagnosticsOptions): Promise<EntireSourcesResponse> {
    const errors: SourceApiError[] = invalidSourceIds.map((sourceId) => ({
        sourceId,
        message: "Invalid source id",
    }));
    const data = await resolveEntireSources({
        ...options,
        onFetchError: (error, id) => {
            errors.push({
                sourceId: id,
                ...describeSourceError(error),
            });
            onFetchError?.(error, id);
        },
    });
    const resolvedSourceIds = new Set(data.map((response) => response.id));
    const omittedSourceIds = options.sourceIds.filter((id) => !resolvedSourceIds.has(id));

    return {
        data,
        meta: {
            generatedAt: options.now,
            requestedSourceCount: options.sourceIds.length + invalidSourceIds.length,
            resolvedSourceCount: data.length,
            partial: errors.length > 0 || omittedSourceIds.length > 0,
            omittedSourceIds,
        },
        errors,
    };
}
