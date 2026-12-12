import type { H3Event } from "h3";
import type { SourceID } from "@shared/types";
import type { SourceBatchPayload, SourceBatchResponse } from "@shared/source-api";

import { createError } from "h3";
import { logger } from "#/utils/logger";
import { getCacheTable } from "#/database/cache";
import { describeSourceError } from "@shared/source-error";
import { resolveSourceBatchSelection } from "@shared/source-batch";
import { hasSourceGetter, fetchSourceItems } from "#/utils/source-fetch";
import { createSourceBatchResponse } from "@shared/source-batch-response";

import { resolveEntireSourcesWithDiagnostics } from "./resolve-entire-sources";

interface ResolveSourceBatchPayloadOptions {
    event?: H3Event;
    now?: number;
    logPrefix?: string;
    signal?: AbortSignal;
    background?: (pending: Promise<unknown>) => void;
    preferCached?: boolean;
    latest?: boolean;
}

export async function resolveSourceBatchPayload(
    payload: SourceBatchPayload,
    {
        event,
        now = Date.now(),
        logPrefix = "v1 batch",
        signal,
        background,
        preferCached,
        latest = payload.latest ?? false,
    }: ResolveSourceBatchPayloadOptions = {}
): Promise<SourceBatchResponse> {
    const selected = resolveSourceBatchSelection(payload);
    if (selected.sourceIds.length > 100) {
        throw createError({
            statusCode: 400,
            message: "Too many sources selected",
        });
    }

    const { sourceIds, invalidSourceIds } = normalizeFetchableSources(selected);
    const cacheTable = await getCacheTable(event);
    const caches =
        (await cacheTable?.getEntire(sourceIds).catch((error: unknown) => {
            logger.warn(`Could not read ${logPrefix} cache.`, describeSourceError(error));
            return [];
        })) ?? [];
    const response = await resolveEntireSourcesWithDiagnostics({
        sourceIds,
        invalidSourceIds,
        cacheEntries: caches,
        signal,
        fetchMissing: (id, collectionSignal) => fetchSourceItems(id, { signal: collectionSignal, event }),
        saveCache: async (id, items) => {
            if (!cacheTable) return;
            await cacheTable.set(id, items);
        },
        now,
        background,
        preferCached,
        latest,
        onFetchError: (error, id) => logger.error(`fetch ${id} ${logPrefix} failed`, describeSourceError(error)),
        onCacheError: (error, id) =>
            logger.warn(`Could not save ${id} ${logPrefix} cache.`, describeSourceError(error)),
    });

    return createSourceBatchResponse(
        {
            ...response,
            meta: {
                ...response.meta,
                partial: response.meta.partial || selected.filterErrors.length > 0,
            },
            errors: [...response.errors, ...selected.filterErrors],
        },
        payload,
        sourceIds
    );
}

export function hasSourceBatchSelector(payload: SourceBatchPayload) {
    return Boolean(
        normalizeStringArray(payload.sources).length ||
        normalizeStringArray(payload.source).length ||
        normalizeStringArray(payload.column).length ||
        normalizeStringArray(payload.type).length
    );
}

function normalizeFetchableSources(selected: { sourceIds: SourceID[]; invalidSourceIds: string[] }) {
    const sourceIds: SourceID[] = [];
    const invalidSourceIds = [...selected.invalidSourceIds];

    for (const sourceId of selected.sourceIds) {
        if (hasSourceGetter(sourceId)) sourceIds.push(sourceId);
        else invalidSourceIds.push(sourceId);
    }

    return { sourceIds, invalidSourceIds };
}

function normalizeStringArray(value: string | string[] | undefined) {
    if (value === undefined) return [];
    return (Array.isArray(value) ? value : [value]).map((item) => item.trim()).filter(Boolean);
}
