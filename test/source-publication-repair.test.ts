import { it, vi, expect, describe } from "vitest";

import { legacySourceSignal } from "../server/utils/fetch";
import { fetchJuejinItems } from "../server/sources/juejin";
import { describeSourceError } from "../shared/source-error";
import { parseFreebufFeed } from "../crawler-platform/sdk/freebuf-source";
import { FREEBUF_RSS_URL, fetchFreebufItems } from "../server/sources/freebuf";
import { resolveSourceResponse } from "../server/utils/resolve-source-response";
import {
    JUEJIN_RANK_URL,
    parseJuejinRank,
    enrichJuejinRank,
    parseJuejinPublication,
    JuejinPublicationCache,
} from "../crawler-platform/sdk/juejin-source";

import type { myFetch } from "../server/utils/fetch";

const now = Date.parse("2026-11-29T00:00:00Z");
const published = Date.parse("2026-11-26T07:53:35Z");
const rank = (count = 30) => ({
    err_no: 0,
    data: Array.from({ length: count }, (_, i) => ({
        content: { content_id: String(1000 + i), title: "Headline " + i, ctime: 0, mtime: now / 1000 },
    })),
});
const page = (url: string, date = "2026-11-26T07:53:35Z") =>
    `<html><head><link rel="canonical" href="${url}"><meta itemprop="datePublished" content="${date}"></head></html>`;
const feed = (link = "https://www.freebuf.com/articles/1") =>
    `<rss version="2.0"><channel><item><title>Fixture</title><link>${link}</link><pubDate>Thu, 26 Nov 2026 07:53:35 GMT</pubDate></item></channel></rss>`;

describe("Juejin publication enrichment", () => {
    it("validates rank schema and caps ordered distinct numeric article IDs", () => {
        const r = rank(50);
        r.data.unshift({ content: { content_id: "../bad", title: "Invalid", ctime: 0, mtime: 0 } }, r.data[0]);
        const items = parseJuejinRank(r, now);
        expect(items).toHaveLength(30);
        expect(items[0]).toEqual({ title: "Headline 0", url: "https://juejin.cn/post/1000" });
        expect(() => parseJuejinRank({ err_no: 2, data: rank().data }, now)).toThrow(/Invalid/);
        expect(() => parseJuejinRank({ data: [] }, now)).toThrow(/no valid/);
        const dated = rank(1);
        dated.data[0].content.ctime = published / 1000;
        expect(parseJuejinRank(dated, now)[0].publishedAt).toBe(published);
    });

    it("only trusts explicit matching canonical head metadata and rejects conflicting or future times", () => {
        const url = "https://juejin.cn/post/1000";
        expect(parseJuejinPublication(page(url), url, now)).toBe(published);
        expect(parseJuejinPublication(page(url, "2026-11-26T15:53:35+08:00"), url, now)).toBe(published);
        expect(parseJuejinPublication(page(url + "1"), url, now)).toBeUndefined();
        expect(parseJuejinPublication(page(url, "2026-11-30T00:00:00Z"), url, now)).toBeUndefined();
        expect(parseJuejinPublication(page(url, "2026-11-26T07:53:35"), url, now)).toBeUndefined();
        expect(
            parseJuejinPublication(
                page(url).replace(
                    "</head>",
                    '<meta property="article:published_time" content="2026-11-25T00:00:00Z"></head>'
                ),
                url,
                now
            )
        ).toBeUndefined();
        expect(
            parseJuejinPublication(
                `<head><link rel="canonical" href="${url}"></head><body><meta itemprop="datePublished" content="2026-11-26T07:53:35Z"></body>`,
                url,
                now
            )
        ).toBeUndefined();
    });

    it("accepts actual Juejin head JSON-LD and matching article wrapper, not unrelated article metadata", () => {
        const url = "https://juejin.cn/post/1000";
        const ld = JSON.stringify([
            { "@type": "BlogPosting", mainEntityOfPage: { "@id": url }, datePublished: "2026-11-26T07:53:35+00:00" },
        ]);
        const html = `<head><link rel="canonical" href="${url}"><script type="application/ld+json">${ld}</script></head>
        <body><article itemscope itemtype="http://schema.org/Article" data-entry-id="1000"><meta itemprop="datePublished" content="2026-11-26T07:53:35Z"></article></body>`;
        expect(parseJuejinPublication(html, url, now)).toBe(published);
        expect(
            parseJuejinPublication(html.replace("2026-11-26T07:53:35Z", "2026-11-25T07:53:35Z"), url, now)
        ).toBeUndefined();
        expect(
            parseJuejinPublication(
                html.replace(/<script[\s\S]*?<\/script>/, "").replace('data-entry-id="1000"', 'data-entry-id="999"'),
                url,
                now
            )
        ).toBeUndefined();
    });

    it("keeps hot-list order and IDs, bounds extra requests and concurrency, and reuses verified times on subsequent reads", async () => {
        const cache = new JuejinPublicationCache();
        let active = 0,
            peak = 0,
            details = 0;
        const fetcher = vi.fn(async (url: string) => {
            if (url === JUEJIN_RANK_URL) return rank();
            details++;
            active++;
            peak = Math.max(peak, active);
            try {
                await new Promise((resolve) => setTimeout(resolve, 2));
                return page(url);
            } finally {
                active--;
            }
        }) as unknown as typeof myFetch;
        const first = await fetchJuejinItems(fetcher, now, cache);
        expect(first).toHaveLength(30);
        expect(first.filter((x) => x.pubDate === published)).toHaveLength(8);
        expect(peak).toBe(2);
        expect(details).toBe(8);
        const second = await fetchJuejinItems(fetcher, now + 600000, cache);
        expect(second.map((x) => x.id)).toEqual(first.map((x) => x.id));
        expect(second.filter((x) => x.pubDate === published)).toHaveLength(16);
        expect(details).toBe(16);
    });

    it("preserves successful rank when details are inaccessible or malformed", async () => {
        const cache = new JuejinPublicationCache();
        const fetcher = vi.fn(async (url: string) => {
            if (url === JUEJIN_RANK_URL) return rank(3);
            if (url.endsWith("1000")) throw Object.assign(new Error("HTTP 403"), { status: 403 });
            if (url.endsWith("1001")) return page("https://juejin.cn/post/9999");
            return page(url);
        }) as unknown as typeof myFetch;
        const items = await fetchJuejinItems(fetcher, now, cache);
        expect(items.map((x) => x.pubDate)).toEqual([undefined, undefined, published]);
    });

    it("stops scheduling new optional calls at the budget boundary", async () => {
        let clock = 0;
        const getPage = vi.fn(async (url: string) => {
            clock = 1900;
            return page(url);
        });
        const result = await enrichJuejinRank(parseJuejinRank(rank(), now), getPage, { now, clock: () => clock });
        expect(getPage.mock.calls.length).toBeLessThanOrEqual(2);
        expect(result).toHaveLength(30);
    });

    it("honors parent cancellation and never publishes cancelled rank results", async () => {
        const controller = new AbortController();
        const fetcher = vi.fn(async (url: string) => {
            if (url === JUEJIN_RANK_URL) return rank();
            controller.abort();
            throw controller.signal.reason;
        }) as unknown as typeof myFetch;
        await expect(
            legacySourceSignal.run(controller.signal, () =>
                fetchJuejinItems(fetcher, now, new JuejinPublicationCache())
            )
        ).rejects.toMatchObject({ name: "AbortError" });
    });

    it("expires cached timestamps", () => {
        const cache = new JuejinPublicationCache();
        cache.set("https://juejin.cn/post/1000", published, now);
        expect(cache.get("https://juejin.cn/post/1000", now + 1000)).toBe(published);
        expect(cache.get("https://juejin.cn/post/1000", now + 86400000)).toBeUndefined();
    });
});

describe("FreeBuf publisher feed", () => {
    it("parses official RSS/Atom items, preserves identity and rejects nonpublisher links", async () => {
        const fetcher = vi.fn().mockResolvedValue(feed()) as unknown as typeof myFetch;
        const items = await fetchFreebufItems(fetcher);
        expect(items).toEqual([
            expect.objectContaining({
                url: "https://www.freebuf.com/articles/1",
                title: "Fixture",
                pubDate: published,
            }),
        ]);
        expect(fetcher).toHaveBeenCalledExactlyOnceWith(
            FREEBUF_RSS_URL,
            expect.objectContaining({ responseType: "text", retry: 0, redirect: "error" })
        );
        expect(() => parseFreebufFeed(feed("https://other.example/article"))).toThrow(/invalid data/);
        expect(
            parseFreebufFeed(
                '<feed><entry><title>Atom</title><link href="https://www.freebuf.com/articles/2"/><updated>2026-11-26T07:53:35Z</updated></entry></feed>'
            )
        ).toHaveLength(1);
    });

    it("selects Atom alternate article links and original publication time, not self links or modification time", () => {
        const xml =
            '<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom fixture</title><link rel="self" href="https://www.freebuf.com/rss"/><link rel="alternate" href="https://www.freebuf.com/articles/2"/><published>2026-11-26T07:53:35Z</published><updated>2026-11-27T00:00:00Z</updated></entry></feed>';
        expect(parseFreebufFeed(xml)).toEqual([
            { title: "Atom fixture", url: "https://www.freebuf.com/articles/2", publishedAt: published },
        ]);
        expect(() =>
            parseFreebufFeed(xml.replace('<link rel="alternate" href="https://www.freebuf.com/articles/2"/>', ""))
        ).toThrow(/invalid data/);
        expect(() => parseFreebufFeed(xml.slice(0, -7))).toThrow(/invalid data/);
        expect(() => parseFreebufFeed('<!DOCTYPE feed [<!ENTITY a "bad">]>' + xml)).toThrow(/invalid data/);
    });

    it("rejects HTML denials, malformed and empty feeds without leaking upstream response text", () => {
        for (const xml of [
            "<html>challenge secret</html>",
            "<rss><channel></channel></rss>",
            feed("javascript:alert(1)"),
        ]) {
            try {
                parseFreebufFeed(xml);
                throw new Error("unexpected valid feed");
            } catch (error) {
                expect(describeSourceError(error)).toEqual({
                    code: "INVALID_OUTPUT",
                    message: "Source returned invalid data.",
                });
            }
        }
    });

    it("does not retry or switch host after 405, keeps stale cache and does not write a false successful snapshot", async () => {
        const failure = Object.assign(new Error("access denied body"), { status: 405 });
        const fetcher = vi.fn().mockRejectedValue(failure) as unknown as typeof myFetch;
        const cached = { id: "old", title: "Cached FreeBuf", url: "https://www.freebuf.com/articles/old" };
        const saveCache = vi.fn().mockResolvedValue(undefined);
        const result = await resolveSourceResponse({
            id: "freebuf",
            cache: { items: [cached], updated: now - 600001 },
            latest: true,
            canRefresh: true,
            degraded: false,
            sourceInterval: 600000,
            now,
            fetchLatest: () => fetchFreebufItems(fetcher),
            saveCache,
        });
        expect(result).toMatchObject({ status: "stale-cache", items: [cached], updatedTime: now - 600001 });
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(saveCache).not.toHaveBeenCalled();
        expect(describeSourceError(failure)).toEqual({ code: "HTTP_FAILED", message: "HTTP 405" });
        await expect(fetchFreebufItems(fetcher)).rejects.toBe(failure);
    });
});
