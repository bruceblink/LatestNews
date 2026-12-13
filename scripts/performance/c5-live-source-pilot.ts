// One bounded direct-source observation. No production API, cache, credentials,
// proxy, challenge solving or periodic schedule is involved.
import { pathToFileURL } from "node:url";

import { articleTimestamp } from "../../shared/article-time";
import { fetchJuejinItems } from "../../server/sources/juejin";
import { describeSourceError } from "../../shared/source-error";
import { fetchSecurityRssItems } from "../../server/utils/security-rss-source";
import { myFetchRaw, type myFetch, legacySourceSignal } from "../../server/utils/fetch";
import { JUEJIN_RANK_URL, parseJuejinRank, JuejinPublicationCache } from "../../crawler-platform/sdk/juejin-source";

export async function runC5LiveSourcePilot(fetchRaw: typeof myFetchRaw = myFetchRaw, clock = Date.now) {
    const startedAt = new Date(clock()).toISOString();
    const sources = ["anquanke", "4hou", "juejin"] as const;
    const samples = [];
    for (const sourceId of sources) {
        const now = clock();
        const start = performance.now();
        const requests: Array<{
            stage: "rss" | "rank" | "detail";
            durationMs: number;
            httpStatus?: number;
            error?: ReturnType<typeof describeSourceError>;
        }> = [];
        let rank: { itemCount: number; publishedItemCount: number } | undefined;
        const fetchOnce: typeof myFetch = async <T>(url: string, options?: Parameters<typeof myFetch>[1]) => {
            const stage = sourceId !== "juejin" ? "rss" : url === JUEJIN_RANK_URL ? "rank" : "detail";
            const requestStarted = performance.now();
            try {
                const response = await fetchRaw<T>(url, { ...options, retry: 0, redirect: "error" });
                requests.push({
                    stage,
                    httpStatus: response.status,
                    durationMs: Math.round(performance.now() - requestStarted),
                });
                if (stage === "rank") {
                    try {
                        const items = parseJuejinRank(response._data, now);
                        rank = {
                            itemCount: items.length,
                            publishedItemCount: items.filter((item) => item.publishedAt !== undefined).length,
                        };
                    } catch {
                        // The adapter still performs its own validation.
                    }
                }
                return response._data as T;
            } catch (error) {
                const safe = describeSourceError(error);
                const status = /^HTTP ([45][0-9]{2})$/.exec(safe.message);
                requests.push({
                    stage,
                    ...(status ? { httpStatus: Number(status[1]) } : {}),
                    error: safe,
                    durationMs: Math.round(performance.now() - requestStarted),
                });
                throw error;
            }
        };
        try {
            const items = await legacySourceSignal.run(AbortSignal.timeout(15000), () =>
                sourceId === "juejin"
                    ? fetchJuejinItems(fetchOnce, now, new JuejinPublicationCache())
                    : fetchSecurityRssItems(sourceId, fetchOnce)
            );
            const published = items
                .map((item) => articleTimestamp(item.pubDate))
                .filter((value): value is number => value !== null && value <= now);
            samples.push({
                sourceId,
                status: items.length ? "success" : "empty",
                itemCount: items.length,
                publishedItemCount: published.length,
                ...(published.length ? { newestPublishedAt: Math.max(...published) } : {}),
                ...(rank ? { rank } : {}),
                requests,
                durationMs: Math.round(performance.now() - start),
            });
        } catch (error) {
            samples.push({
                sourceId,
                status: "failed",
                error: describeSourceError(error),
                itemCount: 0,
                publishedItemCount: 0,
                ...(rank ? { rank } : {}),
                requests,
                durationMs: Math.round(performance.now() - start),
            });
        }
    }
    return { startedAt, scope: "isolated Node direct publisher requests", samples };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    console.log(JSON.stringify(await runC5LiveSourcePilot(), null, 2));
}
