// One bounded direct-source observation. No production API, cache, credentials,
// proxy, challenge solving or periodic schedule is involved.
import { articleTimestamp } from "../../shared/article-time";
import { fetchJuejinItems } from "../../server/sources/juejin";
import { describeSourceError } from "../../shared/source-error";
import { myFetch, legacySourceSignal } from "../../server/utils/fetch";
import { fetchSecurityRssItems } from "../../server/utils/security-rss-source";

const startedAt = new Date().toISOString();
const now = Date.now();
const fetchOnce: typeof myFetch = (url, options) => myFetch(url, { ...options, retry: 0, redirect: "error" });
const sources = [
    ["anquanke", () => fetchSecurityRssItems("anquanke", fetchOnce)],
    ["4hou", () => fetchSecurityRssItems("4hou", fetchOnce)],
    ["juejin", () => fetchJuejinItems(fetchOnce, now)],
] as const;
const samples = [];
for (const [sourceId, collect] of sources) {
    const start = performance.now();
    try {
        const items = await legacySourceSignal.run(AbortSignal.timeout(15000), collect);
        const published = items
            .map((item) => articleTimestamp(item.pubDate))
            .filter((value): value is number => value !== null && value <= now);
        samples.push({
            sourceId,
            status: items.length ? "success" : "empty",
            itemCount: items.length,
            publishedItemCount: published.length,
            ...(published.length ? { newestPublishedAt: Math.max(...published) } : {}),
            durationMs: Math.round(performance.now() - start),
        });
    } catch (error) {
        const candidate = error as { status?: number; statusCode?: number; response?: { status?: number } };
        const status = candidate?.statusCode ?? candidate?.status ?? candidate?.response?.status;
        samples.push({
            sourceId,
            status: "failed",
            ...(typeof status === "number" ? { httpStatus: status } : {}),
            error: describeSourceError(error),
            itemCount: 0,
            publishedItemCount: 0,
            durationMs: Math.round(performance.now() - start),
        });
    }
}
console.log(JSON.stringify({ startedAt, scope: "isolated Node direct publisher requests", samples }, null, 2));
