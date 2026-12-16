import { load } from "cheerio";

import { articleTimestamp } from "../../shared/article-time";

export const JUEJIN_RANK_URL =
    "https://api.juejin.cn/content_api/v1/content/article_rank?category_id=1&type=hot&spider=0";
export const JUEJIN_DETAIL_LIMIT = 8;
export const JUEJIN_DETAIL_BUDGET_MS = 1800;
const ITEM_LIMIT = 30;
const CACHE_LIMIT = 512;
const CACHE_TTL_MS = 86400000;
type Article = { title: string; url: string; publishedAt?: number };
const record = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

export function parseJuejinRank(payload: unknown, now: number): Article[] {
    if (!record(payload) || (payload.err_no !== undefined && payload.err_no !== 0) || !Array.isArray(payload.data)) {
        throw new Error("Invalid Juejin rank response.");
    }
    const items: Article[] = [];
    const seen = new Set<string>();
    for (const entry of payload.data) {
        if (!record(entry) || !record(entry.content)) continue;
        const { content_id: id, title, ctime } = entry.content;
        if (typeof id !== "string" || !/^\d{1,32}$/.test(id) || typeof title !== "string" || !title.trim()) continue;
        if (seen.has(id)) continue;
        seen.add(id);
        const publishedAt = articleTimestamp(ctime);
        items.push({
            title: title.trim(),
            url: "https://juejin.cn/post/" + id,
            ...(publishedAt !== null && publishedAt <= now ? { publishedAt } : {}),
        });
        if (items.length === ITEM_LIMIT) break;
    }
    if (!items.length) throw new Error("Juejin rank returned no valid articles.");
    return items;
}

/** Public page metadata only; do not infer time from an ID, relative age, or modification time. */
export function parseJuejinPublication(html: string, url: string, now: number): number | undefined {
    const $ = load(html);
    const canonical = $('head link[rel="canonical"]').toArray();
    if (canonical.length !== 1 || $(canonical[0]).attr("href") !== url) return undefined;
    const values: unknown[] = $('head meta[itemprop="datePublished"],head meta[property="article:published_time"]')
        .toArray()
        .map((node) => $(node).attr("content"));
    // The actual site places the BlogPosting JSON-LD in head and a matching
    // microdata element directly inside the publisher's article wrapper.
    for (const script of $('head script[type="application/ld+json"]').toArray()) {
        try {
            const payload: unknown = JSON.parse($(script).text());
            for (const entry of Array.isArray(payload) ? payload : [payload]) {
                if (!record(entry) || !["BlogPosting", "Article", "NewsArticle"].includes(String(entry["@type"])))
                    continue;
                const main = entry.mainEntityOfPage;
                if (main === url || (record(main) && main["@id"] === url)) values.push(entry.datePublished);
            }
        } catch {
            /* Invalid unrelated JSON-LD is not evidence. */
        }
    }
    const articleId = url.slice("https://juejin.cn/post/".length);
    if (/^\d{1,32}$/.test(articleId)) {
        for (const wrapper of $("article[data-entry-id][itemscope]").toArray()) {
            if (
                $(wrapper).attr("data-entry-id") === articleId &&
                ["http://schema.org/Article", "https://schema.org/Article"].includes($(wrapper).attr("itemtype") ?? "")
            ) {
                for (const meta of $(wrapper).children('meta[itemprop="datePublished"]').toArray()) {
                    values.push($(meta).attr("content"));
                }
            }
        }
    }
    if (
        !values.length ||
        values.some(
            (value) => typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)
        )
    )
        return undefined;
    const timestamps = values.map(articleTimestamp);
    const timestamp = timestamps[0];
    if (timestamp === null || timestamp > now || timestamps.some((value) => value !== timestamp)) return undefined;
    return timestamp;
}

/** Bounded scalar cache, never retains an in-flight promise or response body. */
export class JuejinPublicationCache {
    private readonly values = new Map<string, { publishedAt: number; expires: number }>();
    private readonly attempts = new Map<string, number>();
    get(url: string, now: number) {
        const value = this.values.get(url);
        if (!value) return undefined;
        if (value.expires <= now || value.publishedAt > now) {
            this.values.delete(url);
            return undefined;
        }
        return value.publishedAt;
    }
    set(url: string, publishedAt: number, now: number) {
        this.values.delete(url);
        this.values.set(url, { publishedAt, expires: now + CACHE_TTL_MS });
        while (this.values.size > CACHE_LIMIT) this.values.delete(this.values.keys().next().value!);
    }

    /** Prefer unattempted pages, then the oldest actual attempt; ties preserve rank order. */
    prioritizeMissing(items: Article[], now: number): Article[] {
        const order = new Map<string, number>();
        for (const [url, attemptedAt] of this.attempts) {
            if (attemptedAt > now || now - attemptedAt >= CACHE_TTL_MS) {
                this.attempts.delete(url);
            } else {
                order.set(url, order.size);
            }
        }
        return [...items].sort((a, b) => (order.get(a.url) ?? -1) - (order.get(b.url) ?? -1));
    }

    /** Record only dispatched requests, never queued candidates or publication evidence. */
    recordAttempt(url: string, now: number) {
        this.attempts.delete(url);
        this.attempts.set(url, now);
        while (this.attempts.size > CACHE_LIMIT) this.attempts.delete(this.attempts.keys().next().value!);
    }
}

export async function enrichJuejinRank(
    items: Article[],
    getPage: (url: string) => Promise<string>,
    {
        signal,
        now,
        cache,
        clock = Date.now,
    }: { signal?: AbortSignal; now: number; cache?: JuejinPublicationCache; clock?: () => number }
): Promise<Article[]> {
    const result = items.map((item) => {
        const publishedAt = item.publishedAt ?? cache?.get(item.url, now);
        return publishedAt === undefined ? { ...item } : { ...item, publishedAt };
    });
    const undated = result.filter((item) => item.publishedAt === undefined);
    const missing = (cache?.prioritizeMissing(undated, now) ?? undated).slice(0, JUEJIN_DETAIL_LIMIT);
    const deadline = clock() + JUEJIN_DETAIL_BUDGET_MS;
    let cursor = 0;
    const worker = async () => {
        while (!signal?.aborted && clock() < deadline && cursor < missing.length) {
            const item = missing[cursor++];
            cache?.recordAttempt(item.url, now);
            try {
                const timestamp = parseJuejinPublication(await getPage(item.url), item.url, now);
                if (timestamp !== undefined) {
                    item.publishedAt = timestamp;
                    cache?.set(item.url, timestamp, now);
                }
            } catch {
                // Optional enrichment cannot turn a successful rank request into a failure.
            }
        }
    };
    await Promise.all([worker(), worker()]);
    signal?.throwIfAborted();
    return result;
}
