import { createApp } from "h3";
import { it, vi, expect, describe, beforeEach } from "vitest";

import itemsHandler from "./[id]/items.get";

const { readSource } = vi.hoisted(() => ({ readSource: vi.fn() }));
vi.mock("#/utils/read-source", () => ({ readSource }));
vi.mock("#/utils/resolve-source-id", () => ({ resolveSourceId: vi.fn((id: string) => id) }));

const app = createApp();
app.get("/api/v1/sources/:id/items", itemsHandler);

describe("single-source item query boundaries", () => {
    beforeEach(() => {
        readSource.mockClear();
        readSource.mockResolvedValue({
            id: "weibo",
            name: "Weibo",
            status: "success",
            updatedTime: 1797004800000,
            items: [
                {
                    id: "article",
                    title: "Article",
                    url: "https://example.test/article",
                    pubDate: 1797004800000,
                },
            ],
        });
    });

    it("normalizes Unix-second since values before filtering", async () => {
        const response = await app.request("/api/v1/sources/weibo/items?since=1797004800");

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
            data: { items: [{ id: "article" }] },
            meta: { since: 1797004800000 },
        });
    });

    it("rejects invalid since values instead of silently disabling the filter", async () => {
        const response = await app.request("/api/v1/sources/weibo/items?since=invalid");

        expect(response.status).toBe(400);
        expect(readSource).not.toHaveBeenCalled();
    });

    it("rejects invalid limits before reading or refreshing the source", async () => {
        readSource.mockClear();
        const response = await app.request("/api/v1/sources/weibo/items?latest=true&limit=1.5");

        expect(response.status).toBe(400);
        expect(readSource).not.toHaveBeenCalled();
    });
});
