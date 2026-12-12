import dataSources from "./data-sources";
import { parseSourceItemsSince } from "./source-items";
import { filterSafeNewsItemLinks } from "./news-url-policy";
import { normalizeNewsItemUrlKey } from "./news-item-schema";

import type { NewsItem, SourceID, SourceResponse } from "./types";

export interface AggregatedSourceItem {
    sourceId: SourceID;
    sourceName: string;
    item: NewsItem;
    publishedAt?: number;
    responseUpdatedTime?: number;
}

export interface AggregatedNewsItem {
    canonicalUrl: string;
    representative: AggregatedSourceItem;
    sources: AggregatedSourceItem[];
}

/** 按规范 URL 聚合来源条目，保留每个来源的映射和一个稳定的展示条目。 */
export function aggregateNewsItems(responses: SourceResponse[]): AggregatedNewsItem[] {
    const grouped = new Map<string, Map<SourceID, AggregatedSourceItem>>();

    for (const response of responses) {
        const sourceName = response.name?.trim() || dataSources[response.id]?.name || String(response.id);
        const responseUpdatedTime = parseSourceItemsSince(response.updatedTime);

        for (const item of filterSafeNewsItemLinks(response.items)) {
            const canonicalUrl = normalizeNewsItemUrlKey(item.url);
            if (!canonicalUrl) continue;

            const candidate: AggregatedSourceItem = {
                sourceId: response.id,
                sourceName,
                item,
                publishedAt: parseSourceItemsSince(item.pubDate ?? item.extra?.date),
                responseUpdatedTime,
            };
            const sourceItems = grouped.get(canonicalUrl) ?? new Map<SourceID, AggregatedSourceItem>();
            const previous = sourceItems.get(response.id);
            if (!previous || compareCandidates(candidate, previous) < 0) sourceItems.set(response.id, candidate);
            grouped.set(canonicalUrl, sourceItems);
        }
    }

    return [...grouped.entries()].map(([canonicalUrl, sourceItems]) => {
        const sources = [...sourceItems.values()].sort((left, right) => left.sourceId.localeCompare(right.sourceId));
        const representative = [...sources].sort(compareCandidates)[0];
        return { canonicalUrl, representative, sources };
    });
}

function compareCandidates(left: AggregatedSourceItem, right: AggregatedSourceItem) {
    const leftTime = left.publishedAt ?? left.responseUpdatedTime ?? 0;
    const rightTime = right.publishedAt ?? right.responseUpdatedTime ?? 0;
    return (
        rightTime - leftTime ||
        left.sourceId.localeCompare(right.sourceId) ||
        String(left.item.id).localeCompare(String(right.item.id)) ||
        left.item.title.localeCompare(right.item.title) ||
        left.item.url.localeCompare(right.item.url)
    );
}
