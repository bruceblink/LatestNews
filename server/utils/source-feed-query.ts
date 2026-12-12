import type { SourceBatchPayload } from "@shared/source-api";

import { z } from "zod";
import { parseSourceItemsSince, normalizeSourceItemsLimit } from "@shared/source-items";

const MAX_SELECTOR_LENGTH = 128;
const MAX_SELECTOR_COUNT = 100;
const MAX_FEED_TEXT_LENGTH = 500;
const selectorValueSchema = z.string().trim().max(MAX_SELECTOR_LENGTH);
const stringOrArraySchema = z.union([selectorValueSchema, z.array(selectorValueSchema).max(MAX_SELECTOR_COUNT)]);
const textSchema = z.union([
    z.string().trim().max(MAX_FEED_TEXT_LENGTH),
    z.array(z.string().trim().max(MAX_FEED_TEXT_LENGTH)).max(1),
]);
const latestSchema = z.union([z.literal("true"), z.literal("false"), z.boolean()]);
const singleValueSchema = z.union([
    z.string().trim().max(MAX_SELECTOR_LENGTH),
    z.number().finite(),
    z.array(z.union([z.string().trim().max(MAX_SELECTOR_LENGTH), z.number().finite()])).max(1),
]);

export const sourceFeedQuerySchema = z.object({
    column: stringOrArraySchema.optional(),
    description: textSchema.optional(),
    limit: singleValueSchema.optional(),
    latest: latestSchema.optional(),
    maxItems: singleValueSchema.optional(),
    q: stringOrArraySchema.optional(),
    since: singleValueSchema.optional(),
    source: stringOrArraySchema.optional(),
    title: textSchema.optional(),
    type: stringOrArraySchema.optional(),
});

export function createSourceFeedPayload(query: z.infer<typeof sourceFeedQuerySchema>): SourceBatchPayload {
    const limitValue = normalizeSingleValue(query.limit);
    const sinceValue = normalizeSingleValue(query.since);
    return {
        column: normalizeOneOrMany(query.column),
        ...(limitValue === undefined ? {} : { limit: normalizeSourceItemsLimit(limitValue) }),
        ...(sinceValue === undefined ? {} : { since: parseSourceItemsSince(sinceValue) ?? undefined }),
        ...(isLatestQuery(query.latest) ? { latest: true } : {}),
        source: normalizeOneOrMany(query.source ?? query.q),
        type: normalizeOneOrMany(query.type),
    };
}

export function validateSourceFeedQuery(query: z.infer<typeof sourceFeedQuerySchema>) {
    const limit = normalizeSingleValue(query.limit);
    const since = normalizeSingleValue(query.since);
    const maxItems = normalizeSingleValue(query.maxItems);
    return (
        (limit === undefined || normalizeSourceItemsLimit(limit) !== undefined) &&
        (since === undefined || parseSourceItemsSince(since) !== undefined) &&
        (maxItems === undefined || normalizePositiveInteger(maxItems, 100) !== undefined)
    );
}

export function getFeedTitle(query: z.infer<typeof sourceFeedQuerySchema>) {
    return normalizeSingleText(query.title) ?? "LatestNews Feed";
}

export function getFeedDescription(query: z.infer<typeof sourceFeedQuerySchema>) {
    return normalizeSingleText(query.description) ?? "LatestNews exported news feed";
}

export function getMaxFeedItems(query: z.infer<typeof sourceFeedQuerySchema>) {
    return normalizePositiveInteger(query.maxItems, 100);
}

export function hasSourceFeedSelector(payload: SourceBatchPayload) {
    return Boolean(
        normalizeStringArray(payload.sources).length ||
        normalizeStringArray(payload.source).length ||
        normalizeStringArray(payload.column).length ||
        normalizeStringArray(payload.type).length
    );
}

function normalizeOneOrMany(value: string | string[] | undefined) {
    const items = normalizeStringArray(value);
    if (!items.length) return undefined;
    return items.length === 1 ? items[0] : items;
}

function normalizeSingleText(value: string | string[] | undefined) {
    if (Array.isArray(value)) return value[0];
    return value;
}

function normalizeSingleValue(value: string | number | Array<string | number> | undefined) {
    if (Array.isArray(value)) return value[0];
    return value;
}

function normalizeStringArray(value: string | string[] | undefined) {
    if (value === undefined) return [];
    return (Array.isArray(value) ? value : [value]).map((item) => item.trim()).filter(Boolean);
}

function normalizePositiveInteger(value: string | number | Array<string | number> | undefined, max: number) {
    const normalized = normalizeSingleValue(value);
    if (normalized === undefined || normalized === "") return undefined;

    const parsed = Number(normalized);
    if (!Number.isInteger(parsed) || parsed <= 0) return undefined;
    return Math.min(Math.floor(parsed), max);
}

function isLatestQuery(value: z.infer<typeof latestSchema> | undefined) {
    return value === true || value === "true";
}
