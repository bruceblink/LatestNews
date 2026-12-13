import { XMLValidator } from "fast-xml-parser";

import { parseRssItems } from "./rss";
import { safeNewsUrl } from "../../shared/news-url-policy";
import { articleTimestamp } from "../../shared/article-time";

export const SECURITY_RSS_ACCEPT = "application/rss+xml, application/atom+xml, application/xml, text/xml";
export const securityRssSources = {
    anquanke: {
        url: "https://api.anquanke.com/data/v1/rss",
        name: "安全客",
        home: "https://www.anquanke.com/",
        hosts: ["www.anquanke.com", "anquanke.com"],
        path: /^\/post\/id\/\d+\/?$/,
        allowRssGuidLink: true,
    },
    "4hou": {
        url: "https://www.4hou.com/feed",
        name: "嘶吼",
        home: "https://www.4hou.com/",
        hosts: ["www.4hou.com", "4hou.com"],
        path: /^\/posts\/[A-Za-z0-9_-]+\/?$/,
        allowRssGuidLink: false,
    },
} as const;
export type SecurityRssSourceId = keyof typeof securityRssSources;

/** Validate the publisher document and article origin before it enters either host. */
export function parseSecurityRssFeed(id: SecurityRssSourceId, xml: string, now = Date.now()) {
    const source = securityRssSources[id];
    try {
        if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) throw new Error("Invalid feed");
        const seen = new Set<string>();
        const output: Array<{ title: string; url: string; publishedAt?: number }> = [];
        for (const item of parseRssItems(xml, { allowRssGuidLink: source.allowRssGuidLink, publicationOnly: true })) {
            const url = safeNewsUrl(item.url);
            if (!url || item.title.length > 500) continue;
            const parsed = new URL(url);
            if (
                parsed.protocol !== "https:" ||
                !(source.hosts as readonly string[]).includes(parsed.hostname) ||
                parsed.port ||
                !source.path.test(parsed.pathname)
            )
                continue;
            const key = parsed.hostname.replace(/^www\./, "") + parsed.pathname.replace(/\/$/, "");
            if (seen.has(key)) continue;
            seen.add(key);
            const publishedAt = securityPublicationTimestamp(item.publishedAt);
            output.push({
                title: item.title,
                url,
                ...(publishedAt !== null && publishedAt <= now ? { publishedAt } : {}),
            });
            if (output.length === 30) break;
        }
        if (output.length) return output;
    } catch {
        // Never surface untrusted response bodies or parser details.
    }
    throw Object.assign(new Error("Source returned invalid data."), { code: "INVALID_OUTPUT" });
}

/** Chinese publisher feeds may omit the timezone, but not the publication clock.
 * Interpret explicit local date-times as UTC+08:00, independent of host TZ.
 * Never invent a date or override a publisher-provided timezone. */
function securityPublicationTimestamp(value?: string): number | null {
    if (!value) return null;
    const input = value.trim();
    const local = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(input);
    if (!local) {
        // A calendar date alone cannot establish the publication clock.
        return /^\d{4}-\d{2}-\d{2}$/.test(input) ? null : articleTimestamp(input);
    }
    const clock = local[1] + "T" + local[2] + ":" + (local[3] ?? "00") + "." + (local[4] ?? "").padEnd(3, "0");
    const asUtc = Date.parse(clock + "Z");
    // Date.parse can silently normalize nonexistent calendar days.
    if (!Number.isFinite(asUtc) || new Date(asUtc).toISOString() !== clock + "Z") return null;
    return articleTimestamp(clock + "+08:00");
}
