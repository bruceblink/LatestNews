import { vi, it, expect, describe } from "vitest";

import { genSources } from "../shared/pre-sources";
import { XIANZHISHE_RSS_URL } from "../server/sources/xianzhishe";
import { securityRssSources } from "../crawler-platform/sdk/security-rss";
import { SPUTNIK_TIMELINE_URL, fetchSputnikNewsItems } from "../server/sources/sputniknewscn";
import { fetchHackerNewsItems, HACKER_NEWS_FRONT_PAGE_URL } from "../server/sources/hackernews";
import { BILIBILI_HOT_SEARCH_URL, fetchBilibiliHotSearchItems } from "../server/sources/bilibili";
import { fetchZhihuHotItems, ZHIHU_PRIMARY_HOT_URL, ZHIHU_FALLBACK_HOT_URL } from "../server/sources/zhihu";

import type { myFetch } from "../server/utils/fetch";

type SourceFetcher = typeof myFetch;

describe("source adapter regressions", () => {
    it("uses stable feed endpoints for security news sources", () => {
        expect(securityRssSources.anquanke.url).toBe("https://api.anquanke.com/data/v1/rss");
        expect(securityRssSources["4hou"].url).toBe("https://www.4hou.com/feed");
        expect(XIANZHISHE_RSS_URL).toBe("https://xz.aliyun.com/feed/");
    });

    it("uses Bilibili's JSON trending API instead of the endpoint returning 412", async () => {
        const fetcher = vi.fn().mockResolvedValue({
            code: 0,
            message: "OK",
            data: {
                list: [
                    {
                        keyword: "serverless crawler",
                        show_name: "Serverless crawler",
                        icon: "https://example.com/icon.png",
                    },
                ],
            },
        }) as unknown as SourceFetcher;

        const items = await fetchBilibiliHotSearchItems(fetcher);

        expect(fetcher).toHaveBeenCalledWith(BILIBILI_HOT_SEARCH_URL, expect.any(Object));
        expect(BILIBILI_HOT_SEARCH_URL).toContain("app.bilibili.com/x/v2/search/trending/ranking");
        expect(items[0]).toMatchObject({
            title: "Serverless crawler",
            url: "https://search.bilibili.com/all?keyword=serverless%20crawler",
            extra: { icon: "https://example.com/icon.png" },
        });
    });

    it("uses the Hacker News front-page API and keeps discussion links and scores", async () => {
        const fetcher = vi.fn().mockResolvedValue({
            hits: [
                { objectID: "123", title: "Hacker News fixture headline", points: 42 },
                { objectID: "124", title: "Second fixture headline", points: 17 },
            ],
        }) as unknown as SourceFetcher;

        const items = await fetchHackerNewsItems(fetcher);

        expect(fetcher).toHaveBeenCalledWith(HACKER_NEWS_FRONT_PAGE_URL, { responseType: "json" });
        expect(items).toHaveLength(2);
        expect(items[0]).toMatchObject({
            title: "Hacker News fixture headline",
            url: "https://news.ycombinator.com/item?id=123",
            extra: { info: "42 points" },
        });
        expect(items[0].id).toBeTruthy();
    });

    it("preserves authoritative HN submission timestamps without inventing missing times", async () => {
        const fetcher = vi.fn().mockResolvedValue({
            hits: [
                { objectID: "1001", title: "Unix time", created_at_i: 1795900000 },
                { objectID: "1002", title: "ISO fallback", created_at: "2026-11-28T20:19:37Z" },
                { objectID: "1003", title: "Missing", created_at_i: 0 },
                { objectID: "1004", title: "Ambiguous", created_at: "2026-11-28T20:19:37" },
            ],
        }) as unknown as SourceFetcher;
        const items = await fetchHackerNewsItems(fetcher);
        expect(items.map((item) => item.pubDate)).toEqual([
            1795900000000,
            Date.parse("2026-11-28T20:19:37Z"),
            undefined,
            undefined,
        ]);
        expect(items[0].url).toBe("https://news.ycombinator.com/item?id=1001");
    });

    it("rejects malformed or empty Hacker News front-page responses", async () => {
        const malformedFetcher = vi.fn().mockResolvedValue({ results: [] }) as unknown as SourceFetcher;
        const emptyFetcher = vi
            .fn()
            .mockResolvedValue({ hits: [{ objectID: "bad-id", title: "" }] }) as unknown as SourceFetcher;

        await expect(fetchHackerNewsItems(malformedFetcher)).rejects.toThrow(
            "Invalid Hacker News Search API response."
        );
        await expect(fetchHackerNewsItems(emptyFetcher)).rejects.toThrow(
            "Hacker News Search API returned no front-page stories."
        );
    });

    it("falls back to Zhihu's public API host and preserves the exact question id", async () => {
        const fetcher = vi
            .fn()
            .mockRejectedValueOnce(new Error("primary returned 403"))
            .mockResolvedValueOnce({
                data: [
                    {
                        detail_text: "100 万热度",
                        target: {
                            title: "Fallback question",
                            url: "https://api.zhihu.com/questions/2070076932834550346",
                            excerpt: "Fallback excerpt",
                        },
                    },
                ],
            }) as unknown as SourceFetcher;

        const items = await fetchZhihuHotItems(fetcher);

        expect(fetcher).toHaveBeenNthCalledWith(1, ZHIHU_PRIMARY_HOT_URL, expect.any(Object));
        expect(fetcher).toHaveBeenNthCalledWith(2, ZHIHU_FALLBACK_HOT_URL, expect.any(Object));
        expect(items[0]).toMatchObject({
            title: "Fallback question",
            url: "https://www.zhihu.com/question/2070076932834550346",
            extra: {
                info: "100 万热度",
                hover: "Fallback excerpt",
            },
        });
    });

    it("fetches Sputnik directly instead of recursively calling LatestNews", async () => {
        const fetcher = vi.fn().mockResolvedValue(`
            <div class="lenta__item">
                <a href="/20260810/example.html">
                    <span class="lenta__item-text">Example headline</span>
                    <time class="lenta__item-date" data-unixtime="1786368000"></time>
                </a>
            </div>
        `) as unknown as SourceFetcher;

        const items = await fetchSputnikNewsItems(fetcher);

        expect(fetcher).toHaveBeenCalledWith(SPUTNIK_TIMELINE_URL);
        expect(items[0]).toMatchObject({
            title: "Example headline",
            url: "https://sputniknews.cn/20260810/example.html",
            extra: { date: 1_786_368_000_000 },
        });
    });

    it("removes the unavailable MKTNews upstream from generated sources", () => {
        const sources = genSources();

        expect(sources).not.toHaveProperty("mktnews");
        expect(sources).not.toHaveProperty("mktnews-flash");
        expect(sources).not.toHaveProperty("freebuf");
        expect(sources.anquanke).toMatchObject({ name: "安全客", column: "china", interval: 1800000 });
        expect(sources["4hou"]).toMatchObject({ name: "嘶吼", column: "china", interval: 1800000 });
    });
});
