import { z } from "zod";

import { safeNewsUrl } from "./news-url-policy";
import { articleTimestamp } from "./article-time";

import type { NewsItem, SourceID } from "./types";

const DEFAULT_LIMIT = 30;
export const MAX_RAW_NEWS_ITEMS = 1000;
const TRACKING_QUERY_PATTERN = /^(utm_|spm$|from$|ref$|source$|share$|fbclid$|gclid$|igshid$|yclid$)/i;

const MAX_NEWS_TITLE_LENGTH = 500;
const MAX_NEWS_TEXT_LENGTH = 8192;
const MAX_NEWS_URL_LENGTH = 4096;
const MAX_NEWS_ID_LENGTH = 160;
const MAX_NEWS_DATE_LENGTH = 128;
const dateValueSchema = z.union([z.number().finite(), z.string().trim().min(1).max(MAX_NEWS_DATE_LENGTH)]);
const iconSchema = z.union([
    z.literal(false),
    z.string().trim().min(1).max(MAX_NEWS_URL_LENGTH),
    z
        .object({
            url: z.string().trim().min(1).max(MAX_NEWS_URL_LENGTH),
            scale: z.number().finite().min(0).max(10),
        })
        .strip(),
]);
const newsItemSchema = z
    .object({
        id: z
            .union([z.string().trim().max(MAX_NEWS_ID_LENGTH), z.number().finite()])
            .optional()
            .nullable(),
        title: z.string().trim().min(1).max(MAX_NEWS_TITLE_LENGTH),
        url: z.string().max(MAX_NEWS_URL_LENGTH),
        mobileUrl: z.string().max(MAX_NEWS_URL_LENGTH).optional().nullable(),
        pubDate: dateValueSchema.optional().nullable(),
        extra: z
            .object({
                hover: z.string().max(MAX_NEWS_TEXT_LENGTH).optional(),
                date: dateValueSchema.optional(),
                info: z.union([z.literal(false), z.string().max(1024)]).optional(),
                diff: z.number().finite().optional(),
                icon: iconSchema.optional(),
            })
            .strip()
            .optional(),
    })
    .strip();

/** Source responses already contain normalized items. Reject invalid wire values rather than repairing them. */
export const wireNewsItemSchema = newsItemSchema
    .extend({
        id: z.union([z.string().trim().min(1).max(MAX_NEWS_ID_LENGTH), z.number().finite()]),
        mobileUrl: z
            .string()
            .max(MAX_NEWS_URL_LENGTH)
            .refine((value) => safeNewsUrl(value) !== undefined)
            .optional(),
        pubDate: dateValueSchema.optional(),
    })
    .refine((item) => safeNewsUrl(item.url) !== undefined);

export interface NormalizeNewsItemsOptions {
    sourceId?: SourceID;
    limit?: number;
}

export interface NewsItemsNormalizationQuality {
    rawItemCount: number;
    truncatedItemCount?: number;
    validItemCount: number;
    invalidItemCount: number;
    duplicateItemCount: number;
    publishedItemCount: number;
    newestPublishedAt?: number;
}

export function normalizeNewsItems(items: unknown[], options: NormalizeNewsItemsOptions = {}): NewsItem[] {
    return normalizeNewsItemsWithQuality(items, options).items;
}

/** Normalize source output and expose counters used by the source-quality report. */
export function normalizeNewsItemsWithQuality(
    items: unknown[],
    options: NormalizeNewsItemsOptions = {}
): { items: NewsItem[]; quality: NewsItemsNormalizationQuality } {
    const limit = options.limit ?? DEFAULT_LIMIT;
    const normalizedItems: NewsItem[] = [];
    const seenUrls = new Set<string>();
    let validItemCount = 0;
    let invalidItemCount = 0;
    let duplicateItemCount = 0;
    let publishedItemCount = 0;
    let newestPublishedAt: number | undefined;

    const inspectedCount = Math.min(items.length, MAX_RAW_NEWS_ITEMS);
    for (let index = 0; index < inspectedCount; index += 1) {
        const normalized = normalizeNewsItem(items[index], options.sourceId);
        if (!normalized) {
            invalidItemCount += 1;
            continue;
        }

        const urlKey = normalizeNewsItemUrlKey(normalized.url);
        if (seenUrls.has(urlKey)) {
            duplicateItemCount += 1;
            continue;
        }
        seenUrls.add(urlKey);
        validItemCount += 1;

        const publishedAt = toTimestamp(normalized.pubDate);
        if (publishedAt !== undefined) {
            publishedItemCount += 1;
            newestPublishedAt = Math.max(newestPublishedAt ?? publishedAt, publishedAt);
        }

        if (normalizedItems.length < limit) normalizedItems.push(normalized);
    }

    return {
        items: normalizedItems,
        quality: {
            rawItemCount: items.length,
            ...(items.length > inspectedCount ? { truncatedItemCount: items.length - inspectedCount } : {}),
            validItemCount,
            invalidItemCount,
            duplicateItemCount,
            publishedItemCount,
            ...(newestPublishedAt !== undefined ? { newestPublishedAt } : {}),
        },
    };
}

export function normalizeNewsItem(item: unknown, sourceId?: SourceID): NewsItem | undefined {
    const parsed = newsItemSchema.safeParse(item);
    if (!parsed.success) return undefined;

    const title = parsed.data.title.trim();
    const url = safeNewsUrl(parsed.data.url);
    if (!title || !url) return undefined;

    const mobileUrl = safeNewsUrl(parsed.data.mobileUrl);
    const extraDate = normalizeDateValue(parsed.data.extra?.date);
    const pubDate = normalizeDateValue(parsed.data.pubDate) ?? extraDate;
    const extra = parsed.data.extra
        ? {
              ...parsed.data.extra,
              date: extraDate,
          }
        : undefined;

    if (extra?.date === undefined) delete extra?.date;

    return {
        ...parsed.data,
        id: normalizeNewsItemId(parsed.data.id, url, sourceId),
        title,
        url,
        mobileUrl: mobileUrl || undefined,
        pubDate,
        extra,
    };
}

export function normalizeNewsItemUrlKey(url: string): string {
    const trimmed = url.trim();
    if (!trimmed) return "";

    try {
        const parsed = new URL(trimmed);
        parsed.hash = "";
        parsed.hostname = parsed.hostname
            .toLowerCase()
            .replace(/^m\./, "")
            .replace(/^www\./, "");

        for (const key of [...parsed.searchParams.keys()]) {
            if (TRACKING_QUERY_PATTERN.test(key)) parsed.searchParams.delete(key);
        }

        const normalized = parsed.toString();
        return normalized.endsWith("/") && parsed.pathname !== "/" ? normalized.slice(0, -1) : normalized;
    } catch {
        return trimmed.replace(/[?#].*$/, "").replace(/\/$/, "");
    }
}

function normalizeNewsItemId(id: string | number | null | undefined, url: string, sourceId?: SourceID) {
    if (typeof id === "number" && Number.isFinite(id)) return id;
    if (typeof id === "string" && id.trim()) return id.trim();

    const prefix = sourceId ? `${sourceId}:` : "";
    return `${prefix}url-${hashString(normalizeNewsItemUrlKey(url))}`;
}

function normalizeDateValue(value: number | string | null | undefined): number | string | undefined {
    if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : undefined;
    if (typeof value !== "string") return undefined;

    const trimmed = value.trim();
    if (!trimmed) return undefined;

    const numericValue = Number(trimmed);
    if (Number.isFinite(numericValue) && numericValue > 0) return numericValue;

    const parsed = articleTimestamp(trimmed);
    return parsed ?? trimmed;
}

function toTimestamp(value: number | string | undefined) {
    return articleTimestamp(value) ?? undefined;
}

function hashString(value: string) {
    let hash = 0;
    for (let index = 0; index < value.length; index += 1) {
        hash = (hash * 31 + value.charCodeAt(index)) % 4294967296;
    }
    return hash.toString(36);
}
