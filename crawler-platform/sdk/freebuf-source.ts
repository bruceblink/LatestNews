import { XMLValidator } from "fast-xml-parser";

import { parseRssItems } from "./rss";
import { safeNewsUrl } from "../../shared/news-url-policy";
import { articleTimestamp } from "../../shared/article-time";

export const FREEBUF_RSS_URL = "https://www.freebuf.com/rss";
export const FREEBUF_FEED_ACCEPT = "application/rss+xml, application/atom+xml, application/xml, text/xml";

/** Do not accept an HTML access-denial response as an empty or successful feed. */
export function parseFreebufFeed(xml: string) {
    try {
        // Reject invalid XML and DTDs before parsing untrusted publisher data.
        if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) {
            throw new Error("Invalid feed XML.");
        }
        const seen = new Set<string>();
        const items = parseRssItems(xml)
            .flatMap((item) => {
                const url = safeNewsUrl(item.url);
                if (!url) return [];
                const parsed = new URL(url);
                if (
                    parsed.protocol !== "https:" ||
                    !["www.freebuf.com", "freebuf.com"].includes(parsed.hostname) ||
                    parsed.port ||
                    seen.has(url)
                )
                    return [];
                seen.add(url);
                const publishedAt = articleTimestamp(item.publishedAt);
                return [{ title: item.title, url, ...(publishedAt !== null ? { publishedAt } : {}) }];
            })
            .slice(0, 30);
        if (items.length) return items;
    } catch {
        // Report only a fixed, safe error; never surface response body or challenge.
    }
    throw Object.assign(new Error("Source returned invalid data."), { code: "INVALID_OUTPUT" });
}
