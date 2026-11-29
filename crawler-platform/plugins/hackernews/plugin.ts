import { load } from "cheerio";

import { defineCrawlerPlugin } from "../../sdk/plugin";
import { CrawlerPlatformError } from "../../core/errors";
import { createLegacyUrlHashId } from "../../sdk/legacy-id";

const manifest = {
    manifestVersion: 1,
    id: "org.latestnews.hackernews",
    name: "Hacker News",
    version: "0.1.1",
    apiVersion: "^1.0.0",
    runtime: "trusted-js",
    entry: "plugin.mjs",
    targets: ["node", "electron"],
    permissions: {
        network: [{ origin: "https://news.ycombinator.com", methods: ["GET"] }],
    },
    sources: [
        {
            id: "hackernews",
            name: "Hacker News",
            kind: "hottest",
            refreshIntervalSeconds: 600,
            column: "tech",
            home: "https://news.ycombinator.com/",
        },
    ],
} as const;

export const hackernewsPlugin = defineCrawlerPlugin(manifest, {
    async collect(context, request) {
        if (request.sourceId !== "hackernews") {
            throw new CrawlerPlatformError("SOURCE_NOT_FOUND", `Unknown Hacker News source ${request.sourceId}.`);
        }

        const response = await context.http.request({
            url: "https://news.ycombinator.com",
            headers: { accept: "text/html" },
        });
        if (response.status < 200 || response.status >= 300) {
            throw new CrawlerPlatformError("HTTP_FAILED", `Hacker News returned status ${response.status}.`);
        }

        const $ = load(response.body);
        const rows = $(".athing").toArray();
        if (rows.length === 0) {
            throw new CrawlerPlatformError("INVALID_PLUGIN", "Hacker News page contains no story rows.");
        }
        return Promise.all(
            rows.flatMap((row) => {
                const element = $(row);
                const title = element.find(".titleline a").first().text().trim();
                const id = element.attr("id");
                if (!title || !id) return [];
                const url = `https://news.ycombinator.com/item?id=${id}`;
                const info = $(`#score_${id}`).text().trim();
                // HN's adjacent subtext row exposes a UTC submission time.
                // Require the matching discussion ID; never use relative age.
                const age = element
                    .next()
                    .find(".age")
                    .filter((_index, el) => $(el).find("a").attr("href") === `item?id=${id}`)
                    .first()
                    .attr("title");
                const timestamp = parseSubmissionTime(age);
                return [
                    createLegacyUrlHashId(url).then((itemId) => ({
                        id: itemId,
                        title,
                        url,
                        ...(timestamp !== undefined ? { publishedAt: timestamp } : {}),
                        ...(info ? { extra: { info } } : {}),
                    })),
                ];
            })
        );
    },
});

function parseSubmissionTime(value: string | undefined): number | undefined {
    // The HTML title omits its UTC suffix. Its exact clock format has been
    // cross-checked with the HN item API; reject all other forms.
    if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(value)) return undefined;
    const timestamp = Date.parse(value + "Z");
    return Number.isFinite(timestamp) && timestamp > 0 && new Date(timestamp).toISOString().slice(0, 19) === value
        ? timestamp
        : undefined;
}

export default hackernewsPlugin;
