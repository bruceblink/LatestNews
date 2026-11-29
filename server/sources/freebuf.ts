import { myFetch } from "../utils/fetch";
import { defineSource, generateUrlHashId } from "../utils/source";
import { FREEBUF_RSS_URL, parseFreebufFeed, FREEBUF_FEED_ACCEPT } from "../../crawler-platform/sdk/freebuf-source";

export { FREEBUF_RSS_URL } from "../../crawler-platform/sdk/freebuf-source";

/** Public publisher feed. Access-denied responses remain collection failures. */
export async function fetchFreebufItems(fetcher: typeof myFetch = myFetch) {
    const xml = await fetcher<string>(FREEBUF_RSS_URL, {
        responseType: "text",
        headers: { accept: FREEBUF_FEED_ACCEPT },
        retry: 0,
        redirect: "error",
    });
    return Promise.all(
        parseFreebufFeed(xml).map(async ({ title, url, publishedAt }) => ({
            id: await generateUrlHashId(url),
            title,
            url,
            ...(publishedAt !== undefined ? { pubDate: publishedAt } : {}),
        }))
    );
}

export default defineSource(() => fetchFreebufItems());
