import { safeNewsUrl } from "./news-url-policy";
import { validArchiveKey } from "./article-archive";

import type { SourceID } from "./types";
import type { TopicEventItem } from "./news-insights";

type TopicIdentity =
    | { status: "registered"; eventId: string }
    | { status: "candidate" | "partial" | "conflict" | "unavailable" | "invalid" };

interface DisplayTopic {
    id: string;
    title: string;
    itemCount: number;
    sources: SourceID[];
    keywords: string[];
    items: TopicEventItem[];
    identity: TopicIdentity;
}

function isCount(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isLabel(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0;
}

function isId(value: unknown): value is string {
    return isLabel(value) && value === value.trim();
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function uniqueStrings(value: unknown, check: (item: unknown) => item is string): string[] | null {
    if (!Array.isArray(value) || !Array.from(value).every(check) || new Set(value).size !== value.length) return null;
    return value;
}

/** An archive link is a claim about a registered event, not a display group. */
function topicIdentity(status: unknown, eventId: unknown): TopicIdentity {
    // Older snapshots did not carry a registration status; do not infer one.
    if (status === undefined) return { status: "candidate" };
    if (!validArchiveKey(eventId)) return { status: "invalid" };
    if (status === "registered") {
        return eventId.startsWith("candidate-") ? { status: "invalid" } : { status, eventId };
    }
    if (status === "candidate" || status === "partial" || status === "conflict" || status === "unavailable") {
        return { status };
    }
    return { status: "invalid" };
}

function validateTopic(value: unknown, itemCount: number, sourceCount: number): DisplayTopic | null {
    const row = asRecord(value);
    if (!row) return null;
    const { id, title, itemCount: count, items, sources, keywords, identityStatus, eventId } = row;
    if (
        !isId(id) ||
        !isLabel(title) ||
        !isCount(count) ||
        count === 0 ||
        count > itemCount ||
        !Array.isArray(items) ||
        items.length !== count
    )
        return null;
    const sourceIds = uniqueStrings(sources, isId);
    const terms = uniqueStrings(keywords, isLabel);
    if (!sourceIds || !sourceIds.length || sourceIds.length > count || sourceIds.length > sourceCount || !terms)
        return null;

    const validItems: TopicEventItem[] = [];
    const memberSources = new Set<string>();
    for (const input of items) {
        const item = asRecord(input);
        if (!item) return null;
        const { id: articleId, sourceId, sourceName, title: articleTitle } = item;
        const url = safeNewsUrl(item.url);
        if (
            typeof articleId !== "string" ||
            !isId(sourceId) ||
            !isLabel(articleTitle) ||
            !url ||
            (sourceName !== undefined && typeof sourceName !== "string")
        )
            return null;
        memberSources.add(sourceId);
        validItems.push({
            id: articleId,
            sourceId: sourceId as SourceID,
            sourceName: sourceName?.trim() ? sourceName : undefined,
            title: articleTitle,
            url,
        });
    }
    if (memberSources.size !== sourceIds.length || sourceIds.some((source) => !memberSources.has(source))) return null;

    return {
        id,
        title,
        itemCount: count,
        sources: sourceIds as SourceID[],
        keywords: terms,
        items: validItems,
        identity: topicIdentity(identityStatus, eventId),
    };
}

/**
 * Preserve display order and invalid slots. The producer returns at most a
 * subset of disjoint item groups; total group counts can be less than, but
 * never more than, the snapshot total. Event IDs and article IDs are not
 * globally unique display keys (same event, different groups or sources).
 */
export function validateTopicEvents(value: unknown, itemCount: unknown, sourceCount: unknown) {
    if (!Array.isArray(value) || !isCount(itemCount) || !isCount(sourceCount)) return null;
    const ids = new Map<string, number>();
    for (const entry of value) {
        const id = asRecord(entry)?.id;
        if (isId(id)) ids.set(id, (ids.get(id) ?? 0) + 1);
    }
    const rows: Array<DisplayTopic | null> = [];
    const activeSources = new Set<SourceID>();
    let total = 0;
    for (const input of value) {
        const topic = validateTopic(input, itemCount, sourceCount);
        if (!topic || ids.get(topic.id) !== 1) {
            rows.push(null);
            continue;
        }
        total += topic.itemCount;
        if (total > itemCount) return null;
        for (const source of topic.sources) activeSources.add(source);
        if (activeSources.size > sourceCount) return null;
        rows.push(topic);
    }
    return rows;
}
