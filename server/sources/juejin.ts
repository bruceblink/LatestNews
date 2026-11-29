import { myFetch, legacySourceSignal } from "../utils/fetch";
import { defineSource, generateUrlHashId } from "../utils/source";
import {
    JUEJIN_RANK_URL,
    parseJuejinRank,
    enrichJuejinRank,
    JuejinPublicationCache,
    JUEJIN_DETAIL_BUDGET_MS,
} from "../../crawler-platform/sdk/juejin-source";

const cache = new JuejinPublicationCache();

export async function fetchJuejinItems(fetcher: typeof myFetch = myFetch, now = Date.now(), publicationCache = cache) {
    const payload: unknown = await fetcher(JUEJIN_RANK_URL, { responseType: "json" });
    const items = parseJuejinRank(payload, now);
    const parent = legacySourceSignal.getStore();
    const controller = new AbortController();
    const abort = () => controller.abort();
    parent?.addEventListener("abort", abort, { once: true });
    if (parent?.aborted) abort();
    const timer = setTimeout(abort, JUEJIN_DETAIL_BUDGET_MS);
    try {
        const enriched = await enrichJuejinRank(
            items,
            (url) =>
                fetcher<string>(url, {
                    responseType: "text",
                    retry: 0,
                    timeout: JUEJIN_DETAIL_BUDGET_MS,
                    redirect: "error",
                    signal: controller.signal,
                }),
            { signal: parent, now, cache: publicationCache }
        );
        return Promise.all(
            enriched.map(async ({ title, url, publishedAt }) => ({
                id: await generateUrlHashId(url),
                title,
                url,
                ...(publishedAt !== undefined ? { pubDate: publishedAt } : {}),
            }))
        );
    } finally {
        clearTimeout(timer);
        parent?.removeEventListener("abort", abort);
    }
}

export default defineSource(() => fetchJuejinItems());
