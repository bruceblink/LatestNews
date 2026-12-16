import { it, vi, expect, describe } from "vitest";

import { legacySourceSignal } from "../server/utils/fetch";
import { fetchJuejinItems } from "../server/sources/juejin";
import { describeSourceError } from "../shared/source-error";
import { fetchSecurityRssItems } from "../server/utils/security-rss-source";
import { resolveSourceResponse } from "../server/utils/resolve-source-response";
import { securityRssSources, parseSecurityRssFeed } from "../crawler-platform/sdk/security-rss";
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
const feed = (link = "https://www.4hou.com/posts/1") =>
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

    it("rejects matching Juejin page evidence with a nonexistent date or rollover clock", () => {
        const url = "https://juejin.cn/post/1000";
        expect(parseJuejinPublication(page(url, "2026-02-30T10:00:00Z"), url, now)).toBeUndefined();
        expect(parseJuejinPublication(page(url, "2026-11-26T24:00:00+08:00"), url, now)).toBeUndefined();
        expect(parseJuejinPublication(page(url, "2024-02-29T10:00:00Z"), url, now)).toBe(Date.UTC(2024, 1, 29, 10));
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

    it("rotates past repeatedly failing top-ranked details without increasing the per-round request budget", async () => {
        const cache = new JuejinPublicationCache();
        const calls: string[] = [];
        const items = parseJuejinRank(rank(), now);
        const getPage = async (url: string) => {
            calls.push(url);
            if (Number(url.split("/").at(-1)) < 1008) throw new Error("HTTP 403");
            return page(url);
        };
        const coverage: number[] = [];
        for (let round = 0; round < 4; round++) {
            const before = calls.length;
            const result = await enrichJuejinRank(items, getPage, { now: now + round * 600000, cache });
            expect(calls.length - before).toBeLessThanOrEqual(8);
            expect(result.map((item) => item.url)).toEqual(items.map((item) => item.url));
            expect(result.slice(0, 8).every((item) => item.publishedAt === undefined)).toBe(true);
            coverage.push(result.filter((item) => item.publishedAt === published).length);
        }
        expect(coverage).toEqual([0, 8, 16, 22]);
        expect(new Set(calls).size).toBe(30);
    });

    it("prioritizes articles not actually requested when the previous work budget expires early", async () => {
        const cache = new JuejinPublicationCache();
        const items = parseJuejinRank(rank(), now);
        let clock = 0;
        const first = vi.fn(async () => {
            clock = 1900;
            throw new Error("unavailable");
        });
        await enrichJuejinRank(items, first, { now, cache, clock: () => clock });
        expect(first).toHaveBeenCalledTimes(1);
        const second = vi.fn(async (url: string) => page(url));
        await enrichJuejinRank(items, second, { now, cache, clock: () => 0 });
        expect(second.mock.calls.map(([url]) => url)).toEqual(items.slice(1, 9).map((item) => item.url));
    });

    it("retries failed articles in oldest-attempt order even for equal sampling times", async () => {
        const cache = new JuejinPublicationCache();
        const items = parseJuejinRank(rank(10), now);
        const calls: string[] = [];
        const getPage = async (url: string) => {
            calls.push(url);
            throw new Error("unavailable");
        };
        await enrichJuejinRank(items, getPage, { now, cache });
        await enrichJuejinRank(items, getPage, { now, cache });
        expect(calls.slice(8)).toEqual([...items.slice(8), ...items.slice(0, 6)].map((item) => item.url));
        calls.length = 0;
        await enrichJuejinRank(items, getPage, { now, cache });
        expect(calls.slice(0, 2)).toEqual(items.slice(6, 8).map((item) => item.url));
    });

    it("expires attempted-page history and restores rank order in a new or time-reset cache", async () => {
        const items = parseJuejinRank(rank(10), now);
        const cache = new JuejinPublicationCache();
        const getPage = vi.fn<(url: string) => Promise<string>>().mockRejectedValue(new Error("unavailable"));
        await enrichJuejinRank(items, getPage, { now, cache });
        getPage.mockClear();
        await enrichJuejinRank(items, getPage, { now: now + 86400000, cache });
        expect(getPage.mock.calls.map(([url]) => url)).toEqual(items.slice(0, 8).map((item) => item.url));
        getPage.mockClear();
        await enrichJuejinRank(items, getPage, { now: now - 1, cache });
        expect(getPage.mock.calls.map(([url]) => url)).toEqual(items.slice(0, 8).map((item) => item.url));
    });

    it("bounds attempt history independently of verified timestamp cache", () => {
        const cache = new JuejinPublicationCache();
        const items = parseJuejinRank(rank(2), now);
        cache.set(items[0].url, published, now);
        cache.recordAttempt(items[0].url, now);
        for (let i = 0; i < 512; i++) cache.recordAttempt("https://juejin.cn/post/" + (2000 + i), now);
        cache.recordAttempt(items[1].url, now);
        expect(cache.prioritizeMissing([items[1], items[0]], now)).toEqual(items);
        expect(cache.get(items[0].url, now)).toBe(published);
    });

    it("preserves stateless rank ordering without a process-local cache", async () => {
        const items = parseJuejinRank(rank(10), now);
        const getPage = vi.fn(async (url: string) => page(url));
        const result = await enrichJuejinRank(items, getPage, { now });
        expect(getPage.mock.calls.map(([url]) => url)).toEqual(items.slice(0, 8).map((item) => item.url));
        expect(result.map((item) => item.url)).toEqual(items.map((item) => item.url));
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

describe("security publisher feeds", () => {
    it("parses official RSS/Atom items, preserves identity and rejects nonpublisher links", async () => {
        const fetcher = vi.fn().mockResolvedValue(feed()) as unknown as typeof myFetch;
        const items = await fetchSecurityRssItems("4hou", fetcher);
        expect(items).toEqual([
            expect.objectContaining({
                url: "https://www.4hou.com/posts/1",
                title: "Fixture",
                pubDate: published,
            }),
        ]);
        expect(fetcher).toHaveBeenCalledExactlyOnceWith(
            securityRssSources["4hou"].url,
            expect.objectContaining({ responseType: "text", retry: 0, redirect: "error" })
        );
        expect(() => parseSecurityRssFeed("4hou", feed("https://other.example/article"))).toThrow(/invalid data/);
        expect(
            parseSecurityRssFeed(
                "4hou",
                '<feed><entry><title>Atom</title><link href="https://www.4hou.com/posts/2"/><updated>2026-11-26T07:53:35Z</updated></entry></feed>'
            )
        ).toEqual([{ title: "Atom", url: "https://www.4hou.com/posts/2" }]);
    });

    it("uses the publisher permalink GUID only for Anquanke RSS and interprets timezone-less timestamps as Beijing time", async () => {
        const xml =
            '<rss version="2.0"><channel><item><title>安全客</title><guid>https://www.anquanke.com/post/id/123</guid><pubDate>2026-11-26 10:22:04</pubDate></item></channel></rss>';
        const expected = Date.parse("2026-11-26T10:22:04+08:00");
        expect(parseSecurityRssFeed("anquanke", xml, Date.parse("2026-12-13T00:00:00Z"))).toEqual([
            { title: "安全客", url: "https://www.anquanke.com/post/id/123", publishedAt: expected },
        ]);
        expect(() => parseSecurityRssFeed("4hou", xml)).toThrow(/invalid data/);
        expect(() => parseSecurityRssFeed("anquanke", xml.replace("<guid>", '<guid isPermaLink="false">'))).toThrow(
            /invalid data/
        );
        expect(() => parseSecurityRssFeed("anquanke", xml.replace("www.anquanke.com", "other.example"))).toThrow(
            /invalid data/
        );
        expect(() => parseSecurityRssFeed("anquanke", xml.replace("/post/id/123", "/"))).toThrow(/invalid data/);
        const fetcher = vi.fn().mockResolvedValue(xml) as unknown as typeof myFetch;
        await expect(fetchSecurityRssItems("anquanke", fetcher)).resolves.toEqual([
            { id: expect.any(String), title: "安全客", url: "https://www.anquanke.com/post/id/123", pubDate: expected },
        ]);
    });

    it("defaults only timezone-less publication clocks to UTC+8 and preserves explicit offsets", () => {
        const sample = (value: string) =>
            "<rss><channel><item><title>Fixture</title><link>https://www.4hou.com/posts/one</link>" +
            value +
            "</item></channel></rss>";
        const parse = (value: string) => parseSecurityRssFeed("4hou", sample(value), now)[0]?.publishedAt;
        expect(parse("<pubDate>2026-11-26 15:53:35</pubDate>")).toBe(published);
        expect(parse("<pubDate>2026-11-26T15:53:35</pubDate>")).toBe(published);
        expect(parse("<pubDate>2026-11-26 15:53</pubDate>")).toBe(Date.parse("2026-11-26T07:53:00Z"));
        expect(parse("<pubDate>2026-11-26T15:53:35.123</pubDate>")).toBe(published + 123);
        expect(parse("<pubDate>2026-11-26T07:53:35Z</pubDate>")).toBe(published);
        expect(parse("<pubDate>Thu, 26 Nov 2026 09:53:35 +0200</pubDate>")).toBe(published);
        for (const value of [
            "",
            "<pubDate/>",
            "<pubDate>2026-11-26</pubDate>",
            "<pubDate>2026-02-30 12:00:00</pubDate>",
            "<pubDate>2026-02-30T12:00:00+08:00</pubDate>",
            "<pubDate>30 Feb 2026 12:00:00 GMT</pubDate>",
            "<pubDate>2026-11-26T24:00:00Z</pubDate>",
            "<pubDate>2026-11-26 24:00:00</pubDate>",
            "<pubDate>2027-01-01 12:00:00</pubDate>",
            "<pubDate>not a date</pubDate>",
        ]) {
            expect(parse(value)).toBeUndefined();
        }
    });

    it("deduplicates publisher article paths, bounds output, and rejects future publication times", () => {
        const items = Array.from(
            { length: 35 },
            (_, index) =>
                "<item><title>Title " +
                index +
                "</title><link>https://www.4hou.com/posts/" +
                index +
                "</link><pubDate>2027-01-01T00:00:00Z</pubDate></item>"
        );
        items.splice(1, 0, "<item><title>Duplicate</title><link>https://4hou.com/posts/0?ref=x</link></item>");
        const parsed = parseSecurityRssFeed("4hou", "<rss><channel>" + items.join("") + "</channel></rss>", now);
        expect(parsed).toHaveLength(30);
        expect(parsed[1].title).toBe("Title 1");
        expect(parsed.every((item) => item.publishedAt === undefined)).toBe(true);
    });

    it("selects Atom alternate article links and original publication time, not self links or modification time", () => {
        const xml =
            '<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom fixture</title><link rel="self" href="https://www.4hou.com/feed"/><link rel="alternate" href="https://www.4hou.com/posts/2"/><published>2026-11-26T07:53:35Z</published><updated>2026-11-27T00:00:00Z</updated></entry></feed>';
        expect(parseSecurityRssFeed("4hou", xml)).toEqual([
            { title: "Atom fixture", url: "https://www.4hou.com/posts/2", publishedAt: published },
        ]);
        expect(() =>
            parseSecurityRssFeed("4hou", xml.replace('<link rel="alternate" href="https://www.4hou.com/posts/2"/>', ""))
        ).toThrow(/invalid data/);
        expect(() => parseSecurityRssFeed("4hou", xml.slice(0, -7))).toThrow(/invalid data/);
        expect(() => parseSecurityRssFeed("4hou", '<!DOCTYPE feed [<!ENTITY a "bad">]>' + xml)).toThrow(/invalid data/);
    });

    it("rejects HTML denials, malformed and empty feeds without leaking upstream response text", () => {
        for (const xml of [
            "<html>challenge secret</html>",
            "<rss><channel></channel></rss>",
            feed("javascript:alert(1)"),
        ]) {
            try {
                parseSecurityRssFeed("4hou", xml);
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
        const cached = { id: "old", title: "Cached security news", url: "https://www.4hou.com/posts/old" };
        const saveCache = vi.fn().mockResolvedValue(undefined);
        const result = await resolveSourceResponse({
            id: "4hou",
            cache: { items: [cached], updated: now - 600001 },
            latest: true,
            canRefresh: true,
            degraded: false,
            sourceInterval: 600000,
            now,
            fetchLatest: () => fetchSecurityRssItems("4hou", fetcher),
            saveCache,
        });
        expect(result).toMatchObject({ status: "stale-cache", items: [cached], updatedTime: now - 600001 });
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(saveCache).not.toHaveBeenCalled();
        expect(describeSourceError(failure)).toEqual({ code: "HTTP_FAILED", message: "HTTP 405" });
        await expect(fetchSecurityRssItems("4hou", fetcher)).rejects.toBe(failure);
    });
});
