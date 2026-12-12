import { articleTimestamp } from "./article-time";

import type { NewsItem } from "./types";

export interface SourceItemsFilterOptions {
    since?: number;
    limit?: number;
}

export function isSourceItemsClearCacheRequest(value: string | boolean | undefined) {
    return value !== undefined && value !== "false" && value !== false;
}

export function filterSourceItems(items: NewsItem[], { since, limit }: SourceItemsFilterOptions = {}) {
    const filtered = since
        ? items.filter((item) => {
              const itemTime = getItemTime(item);
              return itemTime !== undefined && itemTime >= since;
          })
        : items;
    return typeof limit === "number" ? filtered.slice(0, limit) : filtered;
}

export function parseSourceItemsSince(value: string | number | undefined): number | undefined {
    const parsed = articleTimestamp(value);
    return parsed === null ? undefined : parsed;
}

export function normalizeSourceItemsLimit(value: string | number | undefined, max = 100): number | undefined {
    if (value === undefined || value === "") return undefined;

    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0) return undefined;
    return Math.min(Math.floor(parsed), max);
}

function getItemTime(item: NewsItem) {
    return parseSourceItemsSince(item.pubDate ?? item.extra?.date);
}
