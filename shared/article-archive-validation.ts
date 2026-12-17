import { z } from "zod";

import { safeNewsUrl } from "./news-url-policy";
import { validArchiveKey } from "./article-archive";
import { wireNewsItemSchema } from "./news-item-schema";
import { articleTimestamp, articleMilliseconds } from "./article-time";

import type { SourceID } from "./types";
import type { ArticleSearchItem } from "./source-api";

const key = z.string().refine(validArchiveKey);
const eventKey = key.refine((value) => !value.startsWith("candidate-"));
const millis = z.number().refine((value) => articleMilliseconds(value) !== null);
const date = z.union([z.number().finite(), z.string()]);
const items = z.preprocess(
    (value) => (Array.isArray(value) && value.length <= 100 ? value : null),
    z.array(z.unknown())
);
const pageMeta = z.object({
    generatedAt: millis,
    itemCount: z.number().int().nonnegative(),
    limit: z.number().int().min(1).max(100),
});
const searchEnvelope = z.object({
    data: z.object({
        status: z.enum(["ok", "unavailable"]),
        searchMode: z.enum(["fts", "like", "unavailable"]),
        query: z.string(),
        items,
    }),
    meta: pageMeta.extend({ sourceId: z.string().optional(), since: millis.optional() }),
    errors: z.tuple([]),
});
const eventEnvelope = z.object({
    data: z.object({
        eventId: eventKey,
        canonicalEventId: eventKey.optional(),
        registeredAt: millis,
        items,
    }),
    meta: pageMeta.extend({ nextCursor: key.optional() }),
    errors: z.tuple([]),
});

function invalidResponse(): never {
    throw Object.assign(new Error("Invalid archive response"), { code: "ARCHIVE_RESPONSE_INVALID" });
}

export function validateArticleSearchResponse(
    value: unknown,
    query: { q: string; source?: string; since?: string; limit: number }
) {
    const parsed = searchEnvelope.safeParse(value);
    if (!parsed.success) return invalidResponse();
    const { data, meta } = parsed.data;
    const since = query.since === undefined ? undefined : articleTimestamp(query.since);
    if (
        data.query !== query.q.trim() ||
        meta.sourceId !== (query.source?.trim() || undefined) ||
        since === null ||
        meta.since !== since ||
        meta.limit !== query.limit ||
        meta.itemCount !== data.items.length ||
        meta.itemCount > meta.limit ||
        (data.status === "ok"
            ? data.searchMode === "unavailable"
            : data.searchMode !== "unavailable" || data.items.length !== 0)
    )
        return invalidResponse();
    return parsed.data;
}

export interface ArchiveEventIdentity {
    canonicalEventId: string;
    registeredAt: number;
}

export function archiveEventIdentity(data: {
    eventId: string;
    canonicalEventId?: string;
    registeredAt: number;
}): ArchiveEventIdentity {
    return { canonicalEventId: data.canonicalEventId ?? data.eventId, registeredAt: data.registeredAt };
}

export function validateArticleEventResponse(
    value: unknown,
    eventId: string,
    after?: string,
    expectedIdentity?: ArchiveEventIdentity
) {
    const parsed = eventEnvelope.safeParse(value);
    if (!parsed.success) return invalidResponse();
    const { data, meta } = parsed.data;
    const cursor = meta.nextCursor;
    if (
        data.eventId !== eventId ||
        meta.limit !== 30 ||
        meta.itemCount !== data.items.length ||
        meta.itemCount > meta.limit ||
        (cursor !== undefined &&
            ((after !== undefined && cursor <= after) ||
                data.items.some((row) => {
                    const parsedKey = z.object({ articleKey: key }).safeParse(row);
                    return parsedKey.success && parsedKey.data.articleKey > cursor;
                })))
    )
        return invalidResponse();
    // The index may omit unusable rows; its cursor belongs to the raw SQL page.
    // It need not equal the last visible article, even for an empty visible page.
    const identity = archiveEventIdentity(data);
    if (
        expectedIdentity &&
        (identity.canonicalEventId !== expectedIdentity.canonicalEventId ||
            identity.registeredAt !== expectedIdentity.registeredAt)
    ) {
        throw Object.assign(new Error("Event identity changed between pages"), { code: "ARCHIVE_EVENT_CHANGED" });
    }
    return parsed.data;
}

const articleRow = z.object({
    articleKey: key,
    canonicalUrl: z.string(),
    title: z.string().trim().min(1),
    sourceIds: z.array(z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}$/)).max(512),
    item: z.object({
        id: z.unknown(),
        title: z.unknown(),
        url: z.unknown(),
        mobileUrl: z.unknown().optional(),
        pubDate: z.unknown().optional(),
    }),
    publishedAt: z.unknown().optional(),
    eventId: z.unknown().optional(),
    score: z.unknown().optional(),
});

/** Project independently so malformed rows cannot hide valid siblings or enter reading state. */
export function projectArchiveArticle(value: unknown): ArticleSearchItem | undefined {
    const parsed = articleRow.safeParse(value);
    if (!parsed.success) return undefined;
    const row = parsed.data;
    const canonicalUrl = safeNewsUrl(row.canonicalUrl);
    const url = safeNewsUrl(row.item.url);
    const mobileUrl = safeNewsUrl(row.item.mobileUrl);
    const pubDate = date.safeParse(row.item.pubDate);
    const item = wireNewsItemSchema.safeParse({
        id: row.item.id,
        title: row.item.title,
        url,
        ...(mobileUrl ? { mobileUrl } : {}),
        ...(pubDate.success && (typeof pubDate.data === "number" || (pubDate.data.trim() && pubDate.data.length <= 128))
            ? { pubDate: pubDate.data }
            : {}),
    });
    if (!canonicalUrl || !item.success) return undefined;
    const publishedAt = date.safeParse(row.publishedAt);
    const eventId = eventKey.safeParse(row.eventId);
    return {
        articleKey: row.articleKey,
        canonicalUrl,
        title: row.title,
        sourceIds: [...new Set(row.sourceIds)] as SourceID[],
        item: item.data,
        ...(publishedAt.success ? { publishedAt: publishedAt.data } : {}),
        ...(eventId.success ? { eventId: eventId.data } : {}),
        ...(typeof row.score === "number" && Number.isFinite(row.score) ? { score: row.score } : {}),
    };
}
