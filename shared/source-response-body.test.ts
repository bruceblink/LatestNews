import { it, vi, expect, describe } from "vitest";

import { readSourceResponseJson } from "./source-response-body";

describe("bounded source response body", () => {
    it("decodes split UTF-8 and parses JSON at the exact budget", async () => {
        const bytes = new TextEncoder().encode('{"title":"新闻"}');
        const stream = new ReadableStream<Uint8Array>({
            start(controller) {
                for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
                controller.close();
            },
        });
        await expect(readSourceResponseJson(new Response(stream), bytes.length)).resolves.toEqual({ title: "新闻" });
    });

    it("rejects oversized declared length and cancels the body", async () => {
        const cancel = vi.fn();
        const response = new Response(new ReadableStream({ cancel }), { headers: { "content-length": "101" } });
        await expect(readSourceResponseJson(response, 100)).rejects.toMatchObject({ status: 502 });
        expect(cancel).toHaveBeenCalledOnce();
    });

    it("rejects streamed overflow even without content length", async () => {
        const cancel = vi.fn();
        const stream = new ReadableStream<Uint8Array>({
            start(c) {
                c.enqueue(new Uint8Array(11));
            },
            cancel,
        });
        await expect(readSourceResponseJson(new Response(stream), 10)).rejects.toMatchObject({ status: 502 });
        expect(cancel).toHaveBeenCalledOnce();
    });

    it("preserves HTTP status and rejects malformed JSON", async () => {
        await expect(readSourceResponseJson(new Response("forbidden", { status: 403 }))).rejects.toMatchObject({
            status: 403,
        });
        await expect(readSourceResponseJson(new Response("unavailable", { status: 503 }))).rejects.toMatchObject({
            status: 503,
        });
        await expect(readSourceResponseJson(new Response("{bad"))).rejects.toMatchObject({ status: 502 });
    });
});
