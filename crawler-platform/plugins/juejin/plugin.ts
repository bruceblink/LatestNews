import { defineCrawlerPlugin } from "../../sdk/plugin";
import { CrawlerPlatformError } from "../../core/errors";
import { createLegacyUrlHashId } from "../../sdk/legacy-id";
import { JUEJIN_RANK_URL, parseJuejinRank, enrichJuejinRank, JUEJIN_DETAIL_BUDGET_MS } from "../../sdk/juejin-source";

const manifest = {
    manifestVersion: 1,
    id: "org.latestnews.juejin",
    name: "稀土掘金",
    version: "0.1.1",
    apiVersion: "^1.0.0",
    runtime: "trusted-js",
    entry: "plugin.mjs",
    targets: ["node", "electron"],
    permissions: {
        network: [
            { origin: "https://api.juejin.cn", methods: ["GET"] },
            { origin: "https://juejin.cn", methods: ["GET"] },
        ],
    },
    sources: [
        {
            id: "juejin",
            name: "稀土掘金",
            kind: "hottest",
            refreshIntervalSeconds: 600,
            column: "tech",
            home: "https://juejin.cn",
        },
    ],
} as const;

export const juejinPlugin = defineCrawlerPlugin(manifest, {
    async collect(context, request) {
        if (request.sourceId !== "juejin") throw new CrawlerPlatformError("SOURCE_NOT_FOUND", "Unknown Juejin source.");
        const response = await context.http.request({ url: JUEJIN_RANK_URL, headers: { accept: "application/json" } });
        if (response.status < 200 || response.status >= 300)
            throw new CrawlerPlatformError("HTTP_FAILED", "HTTP " + response.status);
        let items: ReturnType<typeof parseJuejinRank>;
        try {
            items = parseJuejinRank(JSON.parse(response.body), context.now());
        } catch {
            throw new CrawlerPlatformError("INVALID_OUTPUT", "Invalid Juejin rank response.");
        }
        // The host cancels outstanding bridge requests when the result arrives.
        const deadline = performance.now() + JUEJIN_DETAIL_BUDGET_MS;
        const enriched = await enrichJuejinRank(
            items,
            async (url) => {
                let timer: ReturnType<typeof setTimeout> | undefined;
                try {
                    const remaining = deadline - performance.now();
                    if (remaining <= 0) throw new Error("Juejin detail budget elapsed.");
                    const page = await Promise.race([
                        context.http.request({ url, headers: { accept: "text/html" } }),
                        new Promise<never>((_, reject) => {
                            timer = setTimeout(() => reject(new Error("Juejin detail budget elapsed.")), remaining);
                        }),
                    ]);
                    if (page.status < 200 || page.status >= 300) throw new Error("Juejin page unavailable.");
                    return page.body;
                } finally {
                    clearTimeout(timer);
                }
            },
            { signal: context.signal, now: context.now(), clock: () => performance.now() }
        );
        return Promise.all(enriched.map(async (item) => ({ id: await createLegacyUrlHashId(item.url), ...item })));
    },
});

export default juejinPlugin;
