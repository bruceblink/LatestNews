import { z } from "zod";

import dataSources from "./data-sources";
import { isKnownCode } from "./source-error";
import { wireNewsItemSchema } from "./news-item-schema";
import { sourceResponseStatuses } from "./source-response-status";
import { normalizeSourceBatchSelector } from "./source-batch-response";
import { filterSourceItems, parseSourceItemsSince, normalizeSourceItemsLimit } from "./source-items";

import type { SourceID, SourceResponse } from "./types";
import type { PublicSourceErrorCode } from "./source-error";
import type { SourceItemsQuery, SourceBatchPayload, SourceBatchResponse, SourceItemsResponse } from "./source-api";

// Reject oversized arrays before the element schema is evaluated.
function boundedArray<T extends z.ZodType>(item: T, maximum: number) {
    return z.preprocess((value) => (Array.isArray(value) && value.length <= maximum ? value : null), z.array(item));
}

const count = z.number().int().nonnegative();
const sourceId = z
    .string()
    .trim()
    .min(1)
    .max(160)
    .transform((value) => value as SourceID);
const sourceIds = boundedArray(sourceId, 100);
const date = z.union([z.number().finite(), z.string().trim().min(1).max(128)]);
const status = z.enum(sourceResponseStatuses);
const limit = z.number().int().min(1).max(100).optional();
const since = z.number().finite().positive().optional();
const sourceErrors = boundedArray(
    z.object({
        sourceId: z.string().max(160).optional(),
        message: z.string().max(1024),
        code: z.custom<PublicSourceErrorCode>(isKnownCode).optional(),
    }),
    512
);

export const sourceResponseSchema = z
    .object({
        id: sourceId,
        name: z.string().max(500).optional(),
        status,
        updatedTime: date,
        items: boundedArray(wireNewsItemSchema, 30),
    })
    .refine((source) => source.status !== "empty" || source.items.length === 0);

export const sourceItemsResponseSchema = z
    .object({
        data: sourceResponseSchema,
        meta: z.object({
            generatedAt: z.number().finite(),
            sourceId,
            status,
            itemCount: count,
            unfilteredItemCount: count.max(30),
            since,
            limit,
        }),
        errors: sourceErrors,
    })
    .refine(
        ({ data, meta }) =>
            data.id === meta.sourceId &&
            data.status === meta.status &&
            data.items.length === meta.itemCount &&
            meta.unfilteredItemCount >= meta.itemCount &&
            filterSourceItems(data.items, meta).length === data.items.length
    );

export const sourceBatchResponseSchema = z
    .object({
        data: boundedArray(sourceResponseSchema, 100),
        meta: z.object({
            generatedAt: z.number().finite(),
            requestedSourceCount: count.max(512),
            resolvedSourceCount: count.max(100),
            partial: z.boolean(),
            omittedSourceIds: sourceIds,
            itemCount: count,
            unfilteredItemCount: count.max(3000),
            filters: z.object({
                sourceIds,
                columns: boundedArray(z.string().max(160), 100),
                types: boundedArray(z.string().max(160), 100),
                since,
                limit,
            }),
        }),
        errors: sourceErrors,
    })
    .refine(({ data, meta, errors }) => {
        const resolved = new Set(data.map((source) => source.id));
        const omitted = new Set(meta.omittedSourceIds);
        const selected = new Set(meta.filters.sourceIds);
        return (
            resolved.size === data.length &&
            omitted.size === meta.omittedSourceIds.length &&
            selected.size === meta.filters.sourceIds.length &&
            [...resolved].every((id) => selected.has(id) && !omitted.has(id)) &&
            [...omitted].every((id) => selected.has(id)) &&
            selected.size === resolved.size + omitted.size &&
            meta.resolvedSourceCount === resolved.size &&
            meta.requestedSourceCount >= selected.size &&
            meta.itemCount === data.reduce((total, source) => total + source.items.length, 0) &&
            meta.unfilteredItemCount >= meta.itemCount &&
            data.every((source) => filterSourceItems(source.items, meta.filters).length === source.items.length) &&
            (meta.partial || (omitted.size === 0 && errors.length === 0 && meta.requestedSourceCount === resolved.size))
        );
    });

function invalidResponse() {
    return Object.assign(new Error("新闻来源响应格式无效。"), { status: 502 });
}

export function validateSourceResponse(value: unknown, expectedId?: SourceID): SourceResponse {
    const parsed = sourceResponseSchema.safeParse(value);
    if (!parsed.success || (expectedId !== undefined && parsed.data.id !== expectedId)) throw invalidResponse();
    return parsed.data;
}

export function validateSourceItemsResponse(
    value: unknown,
    expectedId: SourceID,
    query?: SourceItemsQuery
): SourceItemsResponse {
    const parsed = sourceItemsResponseSchema.safeParse(value);
    if (!parsed.success || parsed.data.data.id !== expectedId) throw invalidResponse();

    if (query && !matchesSourceFilters(parsed.data.meta, query)) throw invalidResponse();

    return parsed.data;
}

export function validateSourceBatchResponse(value: unknown, payload?: SourceBatchPayload): SourceBatchResponse {
    const parsed = sourceBatchResponseSchema.safeParse(value);
    if (!parsed.success) throw invalidResponse();
    if (
        payload &&
        (!matchesSourceFilters(parsed.data.meta.filters, payload) ||
            !matchesSelectorEcho(parsed.data.meta.filters.columns, payload.column) ||
            !matchesSelectorEcho(parsed.data.meta.filters.types, payload.type) ||
            !matchesExplicitSourceScope(parsed.data, payload))
    )
        throw invalidResponse();
    return parsed.data;
}

function matchesSourceFilters(
    filters: { since?: number; limit?: number },
    request: Pick<SourceItemsQuery, "since" | "limit">
): boolean {
    const expectedSince = parseSourceItemsSince(request.since);
    const expectedLimit = normalizeSourceItemsLimit(request.limit);
    return (
        (request.since === undefined || request.since === "" || expectedSince !== undefined) &&
        (request.limit === undefined || request.limit === "" || expectedLimit !== undefined) &&
        filters.since === expectedSince &&
        filters.limit === expectedLimit
    );
}

function matchesSelectorEcho(echo: string[], request: string | string[] | undefined): boolean {
    const expected = normalizeSourceBatchSelector(request);
    return echo.length === expected.length && echo.every((value, index) => value === expected[index]);
}

// Column/type selection is expanded by the remote catalog, so it cannot be
// reconstructed from the client's potentially different source catalog.
function matchesExplicitSourceScope(response: SourceBatchResponse, request: SourceBatchPayload): boolean {
    if (normalizeSourceBatchSelector(request.column).length || normalizeSourceBatchSelector(request.type).length)
        return true;
    const requested = [
        ...normalizeSourceBatchSelector(request.sources),
        ...normalizeSourceBatchSelector(request.source),
    ];
    if (!requested.length) return true;
    const selected = new Set<string>();
    const canonicalByRequested = new Map<string, string>();
    const diagnosticIds = new Set(requested);
    for (const id of requested) {
        const canonicalId = Object.hasOwn(dataSources, id) ? (dataSources[id as SourceID].redirect ?? id) : id;
        canonicalByRequested.set(id, canonicalId);
        selected.add(canonicalId);
        diagnosticIds.add(canonicalId);
    }
    const responseSelected = new Set<string>(response.meta.filters.sourceIds);
    const rejected = new Set(response.errors.map((error) => error.sourceId));
    // The envelope schema already partitions selected IDs into returned and omitted sources.
    // A generic error cannot account for an individual missing requested source.
    return (
        [...canonicalByRequested].every(
            ([id, canonicalId]) => responseSelected.has(canonicalId) || rejected.has(id) || rejected.has(canonicalId)
        ) &&
        response.meta.filters.sourceIds.every((id) => selected.has(id)) &&
        response.errors.every((error) => error.sourceId === undefined || diagnosticIds.has(error.sourceId))
    );
}
