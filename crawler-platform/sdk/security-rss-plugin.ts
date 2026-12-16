import { defineCrawlerPlugin } from "./plugin";
import { createLegacyUrlHashId } from "./legacy-id";
import { CrawlerPlatformError } from "../core/errors";
import { securityRssSources, SECURITY_RSS_ACCEPT, parseSecurityRssFeed } from "./security-rss";

import type { SecurityRssSourceId } from "./security-rss";

export function createSecurityRssPlugin(id: SecurityRssSourceId) {
    const source = securityRssSources[id];
    const manifest = {
        manifestVersion: 1,
        id: "org.latestnews." + id,
        name: source.name,
        version: "0.1.1",
        apiVersion: "^1.0.0",
        runtime: "trusted-js",
        entry: "plugin.mjs",
        targets: ["node", "electron"],
        permissions: { network: [{ origin: new URL(source.url).origin, methods: ["GET"] }] },
        sources: [
            {
                id,
                name: source.name,
                kind: "hottest",
                refreshIntervalSeconds: 1800,
                column: "china",
                title: "网络安全",
                home: source.home,
            },
        ],
    } as const;
    return defineCrawlerPlugin(manifest, {
        async collect(context, request) {
            if (request.sourceId !== id)
                throw new CrawlerPlatformError("SOURCE_NOT_FOUND", "Unknown security RSS source.");
            const response = await context.http.request({ url: source.url, headers: { accept: SECURITY_RSS_ACCEPT } });
            if (response.status < 200 || response.status >= 300)
                throw new CrawlerPlatformError("HTTP_FAILED", "HTTP " + response.status);
            return Promise.all(
                parseSecurityRssFeed(id, response.body, context.now()).map(async (item) => ({
                    id: await createLegacyUrlHashId(item.url),
                    title: item.title,
                    url: item.url,
                    ...(item.publishedAt !== undefined ? { publishedAt: item.publishedAt } : {}),
                }))
            );
        },
    });
}
