import { it, expect, describe } from "vitest";

import { createNewsInsights } from "./news-insights";
import { validateTopicEvents } from "./insight-topics";

const topic = {
    id: "topic-a",
    eventId: "event-v1-stable",
    identityStatus: "candidate",
    title: "Rust runtime",
    itemCount: 2,
    sources: ["hackernews", "weibo"],
    sourceNames: ["Hacker News", "微博"],
    keywords: ["rust", "runtime"],
    items: [
        {
            id: "same-id",
            sourceId: "hackernews",
            sourceName: "Hacker News",
            title: "Rust runtime",
            url: "https://example.test/rust",
        },
        {
            id: "same-id",
            sourceId: "weibo",
            sourceName: "微博",
            title: "Rust release",
            url: "https://example.test/rust",
        },
    ],
};

describe("validateTopicEvents", () => {
    it("accepts subsets, shared URL/article IDs and inactive sources", () => {
        expect(validateTopicEvents([topic], 10, 4)?.[0]).toMatchObject({
            itemCount: 2,
            sources: topic.sources,
            items: topic.items,
        });
        expect(validateTopicEvents([], 10, 4)).toEqual([]);
        expect(validateTopicEvents([], 0, 0)).toEqual([]);
    });

    it.each([
        ["not an array", null, 2, 2],
        ["wrong count type", [topic], "2", 2],
        ["negative count", [topic], -1, 2],
        ["wrong source count", [topic], 2, 2.5],
        ["total group overflow", [topic, { ...topic, id: "topic-b" }], 3, 2],
        [
            "source union overflow",
            [
                topic,
                {
                    ...topic,
                    id: "topic-b",
                    sources: ["hackernews", "v2ex"],
                    items: [topic.items[0], { ...topic.items[1], sourceId: "v2ex" }],
                },
            ],
            4,
            2,
        ],
    ])("rejects invalid panel: %s", (_name, value, total, sources) => {
        expect(validateTopicEvents(value, total, sources)).toBeNull();
    });

    it.each([
        ["null row", null],
        ["blank display ID", { ...topic, id: "" }],
        ["blank title", { ...topic, title: " " }],
        ["zero count", { ...topic, itemCount: 0 }],
        ["unsafe count", { ...topic, itemCount: Number.MAX_SAFE_INTEGER + 1 }],
        ["count disagrees with members", { ...topic, itemCount: 3 }],
        ["missing members", { ...topic, items: undefined }],
        ["null member", { ...topic, items: [topic.items[0], null] }],
        ["duplicate reported source", { ...topic, sources: ["hackernews", "hackernews"] }],
        ["missing reported source", { ...topic, sources: ["hackernews"] }],
        ["different source set", { ...topic, sources: ["hackernews", "v2ex"] }],
        ["non-array source set", { ...topic, sources: "hackernews" }],
        ["keyword shape", { ...topic, keywords: null }],
        ["duplicate keyword", { ...topic, keywords: ["rust", "rust"] }],
        ["invalid member ID", { ...topic, items: [{ ...topic.items[0], id: 4 }, topic.items[1]] }],
        ["invalid member source", { ...topic, items: [{ ...topic.items[0], sourceId: "" }, topic.items[1]] }],
        ["invalid member URL", { ...topic, items: [{ ...topic.items[0], url: "invalid" }, topic.items[1]] }],
        ["invalid member name", { ...topic, items: [{ ...topic.items[0], sourceName: 42 }, topic.items[1]] }],
        ["invalid member title", { ...topic, items: [{ ...topic.items[0], title: "" }, topic.items[1]] }],
    ])("isolates %s while keeping the valid peer", (_name, invalid) => {
        const rows = validateTopicEvents([invalid, { ...topic, id: "peer" }], 10, 2);
        expect(rows?.[0]).toBeNull();
        expect(rows?.[1]?.id).toBe("peer");
    });

    it("marks every duplicate display ID, including an invalid or hidden row", () => {
        const rows = validateTopicEvents([topic, { ...topic, id: "peer" }, { id: topic.id }], 6, 2);
        expect(rows?.map((row) => row?.id ?? null)).toEqual([null, "peer", null]);
    });

    it("permits the same registered event ID for several display groups", () => {
        const registered = { ...topic, identityStatus: "registered" };
        const rows = validateTopicEvents([registered, { ...registered, id: "other" }], 4, 2);
        expect(rows?.map((row) => row?.identity)).toEqual([
            { status: "registered", eventId: "event-v1-stable" },
            { status: "registered", eventId: "event-v1-stable" },
        ]);
    });

    it.each([
        [undefined, "event-v1-stable", "candidate"],
        ["candidate", "event-v1-stable", "candidate"],
        ["candidate", "candidate-v2-key", "candidate"],
        ["partial", "candidate-v2-key", "partial"],
        ["conflict", "candidate-v2-key", "conflict"],
        ["unavailable", "candidate-v2-key", "unavailable"],
        ["registered", "candidate-v2-key", "invalid"],
        ["registered", "bad/id", "invalid"],
        ["registered", "", "invalid"],
        ["registered", "a".repeat(129), "invalid"],
        ["invented", "event-v2-valid", "invalid"],
        [null, "event-v2-valid", "invalid"],
    ])("validates identity %s, %s without losing articles", (identityStatus, eventId, status) => {
        const row = validateTopicEvents([{ ...topic, identityStatus, eventId }], 2, 2)?.[0];
        expect(row?.identity).toEqual({ status });
        expect(row?.items).toHaveLength(2);
    });

    it("accepts runtime source IDs and blank optional source names without fabricating a label", () => {
        const row = validateTopicEvents(
            [
                {
                    ...topic,
                    sources: ["plugin:test", "weibo"],
                    items: [{ ...topic.items[0], sourceId: "plugin:test", sourceName: "" }, topic.items[1]],
                },
            ],
            2,
            2
        )?.[0];
        expect(row?.items[0]).toMatchObject({ sourceId: "plugin:test", sourceName: undefined });
    });

    it("accepts real producer output and leaves unregistered grouping separate from archive identity", () => {
        const now = Date.UTC(2026, 11, 17);
        const result = createNewsInsights(
            [
                {
                    id: "hackernews",
                    name: "Hacker News",
                    status: "success",
                    updatedTime: now,
                    items: [{ id: "same", title: "Rust runtime update", url: "https://example.test/rust" }],
                },
                {
                    id: "weibo",
                    name: "微博",
                    status: "success",
                    updatedTime: now,
                    items: [{ id: "same", title: "Rust runtime update", url: "https://example.test/rust" }],
                },
            ],
            { generatedAt: now }
        );
        expect(result.topicEvents).toHaveLength(1);
        expect(validateTopicEvents(result.topicEvents, result.itemCount, result.sourceCount)?.[0]).toMatchObject({
            itemCount: 2,
            identity: { status: "candidate" },
        });
    });
});
