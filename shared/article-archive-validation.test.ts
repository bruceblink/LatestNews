import { it, expect, describe } from "vitest";

import { projectArchiveArticle, validateArticleEventResponse } from "./article-archive-validation";

const row = {
    articleKey: "article-a",
    canonicalUrl: "https://example.test/a",
    title: "Headline",
    sourceIds: ["hackernews"],
    item: { id: "a", title: "Headline", url: "https://example.test/a" },
};
const event = {
    data: { eventId: "event-one", registeredAt: 1780000000000, items: [] as unknown[] },
    meta: { generatedAt: 1780000000000, itemCount: 0, limit: 30, nextCursor: "article-b" },
    errors: [],
};

describe("archive wire boundary", () => {
    it("keeps a valid row, deduplicates source IDs and omits unusable optional links", () => {
        expect(
            projectArchiveArticle({
                ...row,
                sourceIds: ["hackernews", "ext.config.feed", "hackernews"],
                eventId: "candidate-unregistered",
                publishedAt: {},
                item: { ...row.item, mobileUrl: "javascript:alert(1)" },
            })
        ).toEqual({ ...row, sourceIds: ["hackernews", "ext.config.feed"] });
    });

    it.each([
        null,
        { ...row, articleKey: "bad key" },
        { ...row, canonicalUrl: "javascript:alert(1)" },
        { ...row, title: " " },
        { ...row, sourceIds: [null] },
        { ...row, item: null },
        { ...row, item: { ...row.item, id: null } },
        { ...row, item: { ...row.item, url: "javascript:alert(1)" } },
    ])("isolates malformed archive rows", (value) => {
        expect(projectArchiveArticle(value)).toBeUndefined();
    });

    it("permits a forward cursor beyond an empty or filtered page", () => {
        expect(validateArticleEventResponse(event, "event-one", "article-a")).toEqual(event);
        const partial = { ...event, data: { ...event.data, items: [row] }, meta: { ...event.meta, itemCount: 1 } };
        expect(validateArticleEventResponse(partial, "event-one")).toEqual(partial);
    });

    it("rejects a cursor behind a returned article", () => {
        const invalid = {
            ...event,
            data: { ...event.data, items: [{ ...row, articleKey: "article-z" }] },
            meta: { ...event.meta, itemCount: 1 },
        };
        expect(() => validateArticleEventResponse(invalid, "event-one")).toThrow("Invalid archive response");
    });
});
