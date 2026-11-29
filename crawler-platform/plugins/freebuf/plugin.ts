import { defineCrawlerPlugin } from "../../sdk/plugin";
import { CrawlerPlatformError } from "../../core/errors";
import { createLegacyUrlHashId } from "../../sdk/legacy-id";
import { FREEBUF_RSS_URL, parseFreebufFeed, FREEBUF_FEED_ACCEPT } from "../../sdk/freebuf-source";

const manifest = {
    manifestVersion: 1,
    id: "org.latestnews.freebuf",
    name: "Freebuf",
    version: "0.1.1",
    apiVersion: "^1.0.0",
    runtime: "trusted-js",
    entry: "plugin.mjs",
    targets: ["node", "electron"],
    permissions: {
        network: [{ origin: "https://www.freebuf.com", methods: ["GET"] }],
    },
    sources: [
        {
            id: "freebuf",
            name: "Freebuf",
            kind: "hottest",
            refreshIntervalSeconds: 600,
            column: "china",
            title: "网络安全",
            home: "https://www.freebuf.com/",
        },
    ],
} as const;

export const freebufPlugin = defineCrawlerPlugin(manifest, {
    async collect(context, request) {
        if (request.sourceId !== "freebuf") {
            throw new CrawlerPlatformError("SOURCE_NOT_FOUND", `Unknown Freebuf source ${request.sourceId}.`);
        }

        const response = await context.http.request({ url: FREEBUF_RSS_URL, headers: { accept: FREEBUF_FEED_ACCEPT } });
        if (response.status < 200 || response.status >= 300)
            throw new CrawlerPlatformError("HTTP_FAILED", "HTTP " + response.status);
        const items = parseFreebufFeed(response.body);

        return Promise.all(
            items.map(async (item) => ({
                id: await createLegacyUrlHashId(item.url),
                title: item.title,
                url: item.url,
                ...(item.publishedAt ? { publishedAt: item.publishedAt } : {}),
            }))
        );
    },
});

export default freebufPlugin;
