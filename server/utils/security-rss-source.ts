import { myFetch } from "./fetch";
import { generateUrlHashId } from "./source";
import { securityRssSources, SECURITY_RSS_ACCEPT, parseSecurityRssFeed } from "../../crawler-platform/sdk/security-rss";

import type { SecurityRssSourceId } from "../../crawler-platform/sdk/security-rss";

export async function fetchSecurityRssItems(id: SecurityRssSourceId, fetcher: typeof myFetch = myFetch) {
    const xml = await fetcher<string>(securityRssSources[id].url, {
        responseType: "text",
        headers: { accept: SECURITY_RSS_ACCEPT },
        retry: 0,
        redirect: "error",
    });
    return Promise.all(
        parseSecurityRssFeed(id, xml).map(async ({ title, url, publishedAt }) => ({
            id: await generateUrlHashId(url),
            title,
            url,
            ...(publishedAt !== undefined ? { pubDate: publishedAt } : {}),
        }))
    );
}
