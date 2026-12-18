import { it, vi, expect, describe, afterEach } from "vitest";

import { createNewsInsights } from "../../shared/news-insights";
import { createDynamicSourceId } from "../../shared/dynamic-source-id";
import { sourceApi, getSourceItemsPath } from "../../shared/source-api";
import { createSourceMetadataResponse, createSourceMetadataItemResponse } from "../../shared/source-metadata";
import {
    clearRuntimeSourceCatalog,
    registerRuntimeSourceCatalog,
    createRuntimeSourceMetadataItem,
} from "../../shared/runtime-source-catalog";
import {
    fetchSource,
    fetchArchiveEvent,
    fetchNewsInsights,
    fetchSourceBatchV1,
    fetchSourceItemsV1,
    fetchSourceMetadata,
    searchArticleArchive,
    fetchSourceMetadataItem,
    fetchSourceHealthSummary,
} from "./source.service";

import type { SourceID, SourceResponse } from "../../shared/types";
import type { DesktopCollectionMode } from "../../shared/desktop-collection-mode";

const { mockMyFetch } = vi.hoisted(() => ({ mockMyFetch: vi.fn() }));

vi.mock("~/utils", () => ({ myFetch: mockMyFetch, fetchSourceJson: mockMyFetch }));

const remoteSource = createSource("hackernews", "Remote headline", "remote-1");
const localSource = createSource("pcbeta-windows11", "Local headline", "local-1");
const localHackerNewsSource = createSource("hackernews", "Local headline", "local-1");
const dynamicSourceId = createDynamicSourceId("org.latestnews.desktop-test", "latest");
const configuredSourceId = createDynamicSourceId("config", "rss-feed");

describe("desktop local crawler routing", () => {
    afterEach(() => {
        mockMyFetch.mockReset();
        vi.unstubAllGlobals();
        clearRuntimeSourceCatalog();
    });

    it("does not substitute local collector data for history", async () => {
        const bridge = createDesktopBridge(
            ["hackernews"],
            { hackernews: localHackerNewsSource },
            "https://news.example.com",
            [],
            createHealthSummary(),
            "local"
        );
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        await expect(searchArticleArchive({ q: "history", limit: 30 })).rejects.toMatchObject({
            code: "ARCHIVE_REMOTE_REQUIRED",
        });
        await expect(fetchArchiveEvent("event-reviewed")).rejects.toMatchObject({ code: "ARCHIVE_REMOTE_REQUIRED" });
        expect(mockMyFetch).not.toHaveBeenCalled();
        expect(bridge.fetchCrawlerSource).not.toHaveBeenCalled();
    });

    it("keeps history authorization errors and rejects candidate event navigation", async () => {
        const bridge = createDesktopBridge(["hackernews"], { hackernews: localHackerNewsSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        const error = Object.assign(new Error("forbidden"), { status: 403 });
        mockMyFetch.mockRejectedValue(error);
        await expect(searchArticleArchive({ q: "history", limit: 30 })).rejects.toBe(error);
        await expect(fetchArchiveEvent("candidate-v2-abc")).rejects.toMatchObject({ status: 400 });
        expect(mockMyFetch).toHaveBeenCalledTimes(1);
        expect(bridge.fetchCrawlerSource).not.toHaveBeenCalled();
    });

    it("validates the history search response against the requested filters", async () => {
        const bridge = createDesktopBridge(["hackernews"], { hackernews: localHackerNewsSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        const query = { q: "history", source: "hackernews", since: "2026-11-01", limit: 30 };
        const data = { status: "ok", searchMode: "fts", query: "history", items: [] };
        const meta = {
            generatedAt: 1780000000000,
            itemCount: 0,
            sourceId: "hackernews",
            since: Date.parse("2026-11-01"),
            limit: 30,
        };
        const result = { data, meta, errors: [] };
        for (const broken of [
            { ...result, data: { ...data, query: "other" } },
            { ...result, data: { ...data, searchMode: "unavailable" } },
            { ...result, meta: { ...meta, sourceId: "other" } },
            { ...result, meta: { ...meta, since: undefined } },
            { ...result, meta: { ...meta, itemCount: 1 } },
            { ...result, meta: { ...meta, generatedAt: NaN } },
            { ...result, meta: { ...meta, limit: 50 } },
            { ...result, errors: [{}] },
        ]) {
            mockMyFetch.mockResolvedValueOnce(broken);
            await expect(searchArticleArchive(query)).rejects.toMatchObject({ code: "ARCHIVE_RESPONSE_INVALID" });
        }
        mockMyFetch.mockResolvedValueOnce(result);
        await expect(searchArticleArchive(query)).resolves.toEqual(result);
        mockMyFetch.mockResolvedValueOnce({
            ...result,
            data: { ...data, status: "unavailable", searchMode: "unavailable" },
        });
        await expect(searchArticleArchive(query)).rejects.toMatchObject({ status: 503 });
        expect(bridge.fetchCrawlerSource).not.toHaveBeenCalled();
    });

    it("rejects nonadvancing event cursors and inconsistent page identities", async () => {
        const bridge = createDesktopBridge(["hackernews"], { hackernews: localHackerNewsSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        const identity = { canonicalEventId: "event-canonical", registeredAt: 1780000000000 };
        const data = { eventId: "event-reviewed", ...identity, items: [] };
        const meta = { generatedAt: 1780000000000, itemCount: 0, limit: 30, nextCursor: "article-z" };
        const result = { data, meta, errors: [] };
        for (const broken of [
            { ...result, meta: { ...meta, nextCursor: "article-a" } },
            { ...result, meta: { ...meta, nextCursor: "article-0" } },
            { ...result, meta: { ...meta, itemCount: 1 } },
            { ...result, data: { ...data, canonicalEventId: "candidate-invalid" } },
        ]) {
            mockMyFetch.mockResolvedValueOnce(broken);
            await expect(fetchArchiveEvent("event-reviewed", "article-a")).rejects.toMatchObject({
                code: "ARCHIVE_RESPONSE_INVALID",
            });
        }
        for (const changed of [
            { ...data, canonicalEventId: "event-other" },
            { ...data, registeredAt: identity.registeredAt + 1 },
        ]) {
            mockMyFetch.mockResolvedValueOnce({ ...result, data: changed });
            await expect(fetchArchiveEvent("event-reviewed", "article-a", undefined, identity)).rejects.toMatchObject({
                code: "ARCHIVE_EVENT_CHANGED",
            });
        }
        mockMyFetch.mockResolvedValueOnce(result);
        await expect(fetchArchiveEvent("event-reviewed", "article-a", undefined, identity)).resolves.toEqual(result);
        expect(bridge.fetchCrawlerSource).not.toHaveBeenCalled();
    });

    it("uses the remote API before an enabled local source", async () => {
        const bridge = createDesktopBridge(["hackernews"], { hackernews: localHackerNewsSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        mockMyFetch.mockResolvedValue(createItemsEnvelope(remoteSource));

        const headers = { Authorization: "Bearer test-token" };
        await expect(fetchSource({ id: "hackernews", latest: true }, headers)).resolves.toEqual(remoteSource);

        expect(mockMyFetch).toHaveBeenCalledWith(getSourceItemsPath("hackernews"), {
            query: { latest: true },
            headers,
        });
        expect(bridge.fetchCrawlerSource).not.toHaveBeenCalled();
    });

    it("falls back to an enabled local source after a retryable remote failure", async () => {
        const bridge = createDesktopBridge(["hackernews"], { hackernews: localHackerNewsSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        mockMyFetch.mockRejectedValue(Object.assign(new Error("bad gateway"), { status: 502 }));

        await expect(fetchSource({ id: "hackernews" })).resolves.toEqual(localHackerNewsSource);
        expect(bridge.fetchCrawlerSource).toHaveBeenCalledWith("hackernews");
    });

    it("does not fall back when the remote API rejects authorization", async () => {
        const bridge = createDesktopBridge(["hackernews"], { hackernews: localHackerNewsSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        const error = Object.assign(new Error("unauthorized"), { status: 401 });
        mockMyFetch.mockRejectedValue(error);

        await expect(fetchSource({ id: "hackernews" })).rejects.toBe(error);
        expect(bridge.fetchCrawlerSource).not.toHaveBeenCalled();
    });

    it("keeps a successful empty remote result", async () => {
        const bridge = createDesktopBridge(["hackernews"], { hackernews: localHackerNewsSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        mockMyFetch.mockResolvedValue(createItemsEnvelope({ ...remoteSource, status: "empty", items: [] }));

        await expect(fetchSource({ id: "hackernews" })).resolves.toMatchObject({ status: "empty", items: [] });
        expect(bridge.fetchCrawlerSource).not.toHaveBeenCalled();
    });

    it("uses local sources without calling the remote API when no URL is configured", async () => {
        const bridge = createDesktopBridge(["hackernews"], { hackernews: localHackerNewsSource }, "");
        vi.stubGlobal("window", { latestNewsDesktop: bridge });

        await expect(fetchSource({ id: "hackernews" })).resolves.toEqual(localHackerNewsSource);
        expect(mockMyFetch).not.toHaveBeenCalled();
        expect(bridge.fetchCrawlerSource).toHaveBeenCalledWith("hackernews");
    });

    it("reports an unsupported local source when no remote API is configured", async () => {
        const bridge = createDesktopBridge([], {}, "");
        vi.stubGlobal("window", { latestNewsDesktop: bridge });

        await expect(fetchSource({ id: "hackernews" })).rejects.toThrow("未配置远端新闻 API");
        expect(mockMyFetch).not.toHaveBeenCalled();
    });

    it("applies source-items filters to local fallback results", async () => {
        const source = createSource("hackernews", "Local headline", "local-1", [
            { id: "new", title: "New item", url: "https://local.example.test/new", pubDate: 300_000_000_000 },
            { id: "old", title: "Old item", url: "https://local.example.test/old", pubDate: 100_000_000_000 },
        ]);
        const bridge = createDesktopBridge(["hackernews"], { hackernews: source });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        mockMyFetch.mockRejectedValue(Object.assign(new Error("unavailable"), { status: 503 }));

        const response = await fetchSourceItemsV1("hackernews", { since: 200_000_000_000, limit: 1 });

        expect(response.data.items).toEqual([source.items[0]]);
        expect(response.meta).toMatchObject({
            sourceId: "hackernews",
            status: "success",
            itemCount: 1,
            unfilteredItemCount: 2,
            since: 200_000_000_000,
            limit: 1,
        });
    });

    it("rejects a remote source response that ignores requested filters", async () => {
        const bridge = createDesktopBridge([], {}, "https://news.example.com");
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        const query = { since: 200_000_000_000, limit: 1 };
        mockMyFetch.mockResolvedValue(createItemsEnvelope(remoteSource));

        await expect(fetchSourceItemsV1("hackernews", query)).rejects.toMatchObject({ status: 502 });
        expect(bridge.fetchCrawlerSource).not.toHaveBeenCalled();

        mockMyFetch.mockResolvedValue(createItemsEnvelope(remoteSource, query));
        await expect(fetchSourceItemsV1("hackernews", query)).rejects.toMatchObject({ status: 502 });
        const eligible = {
            ...remoteSource,
            items: remoteSource.items.map((item) => ({ ...item, pubDate: query.since })),
        };
        mockMyFetch.mockResolvedValue(createItemsEnvelope(eligible, query));
        await expect(fetchSourceItemsV1("hackernews", query)).resolves.toMatchObject({
            meta: { since: 200_000_000_000, limit: 1 },
        });
    });

    it("merges remote and local source responses when the remote omits a local source", async () => {
        const bridge = createDesktopBridge(["pcbeta-windows11"], { "pcbeta-windows11": localSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        mockMyFetch.mockResolvedValue(createBatchEnvelope([remoteSource], ["pcbeta-windows11"]));

        const response = await fetchSourceBatchV1({ sources: ["hackernews", "pcbeta-windows11"] });

        expect(response).toMatchObject({
            data: [remoteSource, localSource],
            meta: { requestedSourceCount: 2, resolvedSourceCount: 2, partial: true, omittedSourceIds: [] },
        });
        expect(mockMyFetch).toHaveBeenCalledWith(sourceApi.sourceBatchV1, {
            method: "POST",
            body: { sources: ["hackernews", "pcbeta-windows11"] },
        });
    });

    it("applies normal feed filters after merging remote and local sources", async () => {
        const bridge = createDesktopBridge(["pcbeta-windows11"], { "pcbeta-windows11": localSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        mockMyFetch.mockResolvedValue(createBatchEnvelope([remoteSource], ["pcbeta-windows11"]));

        const response = await fetchSourceBatchV1({ sources: ["hackernews", "pcbeta-windows11"], limit: 1 });

        expect(response.data).toEqual([
            { ...remoteSource, items: [remoteSource.items[0]] },
            { ...localSource, items: [localSource.items[0]] },
        ]);
        expect(response.meta.filters).toEqual({
            sourceIds: ["hackernews", "pcbeta-windows11"],
            columns: [],
            types: [],
            limit: 1,
        });
    });

    it("uses a registered dynamic source when the remote response omits it", async () => {
        registerRuntimeSourceCatalog([
            createRuntimeSourceMetadataItem({ id: dynamicSourceId, name: "Desktop Dynamic", interval: 300_000 }),
        ]);
        const dynamicSource = createSource(dynamicSourceId, "Local dynamic headline", "dynamic-1");
        const bridge = createDesktopBridge([dynamicSourceId], { [dynamicSourceId]: dynamicSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        mockMyFetch.mockResolvedValue(createBatchEnvelope([remoteSource], [dynamicSourceId]));

        const response = await fetchSourceBatchV1({ sources: ["hackernews", dynamicSourceId] });

        expect(response.data.map((source) => source.id)).toEqual(["hackernews", dynamicSourceId]);
        expect(bridge.fetchCrawlerSource).toHaveBeenCalledWith(dynamicSourceId);
        expect(mockMyFetch).toHaveBeenCalledWith(sourceApi.sourceBatchV1, {
            method: "POST",
            body: { sources: ["hackernews", dynamicSourceId] },
        });
    });

    it("uses local sources for the whole batch after a retryable remote failure", async () => {
        const bridge = createDesktopBridge(["pcbeta-windows11"], { "pcbeta-windows11": localSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        mockMyFetch.mockRejectedValue(Object.assign(new Error("bad gateway"), { status: 502 }));

        const response = await fetchSourceBatchV1({ sources: ["pcbeta-windows11"] });

        expect(response.data.map((source) => source.id)).toEqual(["pcbeta-windows11"]);
        expect(response.errors).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ message: expect.stringContaining("local collection was used") }),
            ])
        );
    });

    it("rejects a remote batch that ignores the requested time or count filter", async () => {
        const envelope = createBatchEnvelope([remoteSource]);
        mockMyFetch.mockResolvedValue(envelope);
        await expect(fetchSourceBatchV1({ sources: ["hackernews"], since: 200_000_000_000 })).rejects.toMatchObject({
            status: 502,
        });
        await expect(fetchSourceBatchV1({ sources: ["hackernews"], limit: 1 })).rejects.toMatchObject({
            status: 502,
        });
        mockMyFetch.mockResolvedValue({
            ...envelope,
            meta: { ...envelope.meta, filters: { ...envelope.meta.filters, since: 200_000_000_000, limit: 2 } },
        });
        await expect(
            fetchSourceBatchV1({ sources: ["hackernews"], since: 200_000_000_000, limit: 2 })
        ).rejects.toMatchObject({ status: 502 });
        const eligible = {
            ...remoteSource,
            items: remoteSource.items.map((item) => ({ ...item, pubDate: 200_000_000_000 })),
        };
        mockMyFetch.mockResolvedValue({
            ...envelope,
            data: [eligible],
            meta: { ...envelope.meta, filters: { ...envelope.meta.filters, since: 200_000_000_000, limit: 2 } },
        });
        await expect(
            fetchSourceBatchV1({ sources: ["hackernews"], since: 200_000_000_000, limit: 2 })
        ).resolves.toMatchObject({
            meta: { filters: { since: 200_000_000_000, limit: 2 } },
        });
    });

    it("rejects a remote batch with wrong column/type echoes", async () => {
        const query = { column: "tech", type: ["hottest"] };
        const envelope = createBatchEnvelope([remoteSource]);
        mockMyFetch.mockResolvedValue(envelope);
        await expect(fetchSourceBatchV1(query)).rejects.toMatchObject({ status: 502 });
        const response = {
            ...envelope,
            meta: { ...envelope.meta, filters: { ...envelope.meta.filters, columns: ["tech"], types: ["hottest"] } },
        };
        mockMyFetch.mockResolvedValue(response);
        await expect(fetchSourceBatchV1(query)).resolves.toEqual(response);
    });

    it("rejects an unrelated batch source before exposing its articles", async () => {
        mockMyFetch.mockResolvedValue(createBatchEnvelope([remoteSource]));
        await expect(fetchSourceBatchV1({ sources: ["weibo"] })).rejects.toMatchObject({ status: 502 });
    });

    it("rejects a malformed remote batch before exposing it to the Feed", async () => {
        mockMyFetch.mockResolvedValue({ data: [], meta: {} });
        await expect(fetchSourceBatchV1({ sources: ["hackernews"] })).rejects.toMatchObject({ status: 502 });
    });

    it("falls back to a validated local source when the remote response is malformed", async () => {
        const bridge = createDesktopBridge(["pcbeta-windows11"], { "pcbeta-windows11": localSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        mockMyFetch.mockResolvedValue({ data: "invalid" });
        const result = await fetchSourceBatchV1({ sources: ["pcbeta-windows11"] });
        expect(result.data).toEqual([localSource]);
        expect(result.errors).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ message: expect.stringContaining("local collection was used") }),
            ])
        );
    });

    it("does not expose a malformed local bridge result", async () => {
        const bridge = createDesktopBridge(
            ["pcbeta-windows11"],
            {
                "pcbeta-windows11": {
                    ...localSource,
                    items: [{ id: "bad", title: "Bad", url: "javascript:alert(1)" }],
                },
            },
            ""
        );
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        const result = await fetchSourceBatchV1({ sources: ["pcbeta-windows11"] });
        expect(result.data).toEqual([]);
        expect(result.meta.partial).toBe(true);
        expect(result.meta.omittedSourceIds).toEqual(["pcbeta-windows11"]);
    });

    it("does not use local sources when the remote batch rejects authorization", async () => {
        const bridge = createDesktopBridge(["pcbeta-windows11"], { "pcbeta-windows11": localSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        const error = Object.assign(new Error("forbidden"), { status: 403 });
        mockMyFetch.mockRejectedValue(error);

        await expect(fetchSourceBatchV1({ sources: ["pcbeta-windows11"] })).rejects.toBe(error);
        expect(bridge.fetchCrawlerSource).not.toHaveBeenCalled();
    });

    it("serves built-in source metadata locally when the remote API is not configured", async () => {
        const bridge = createDesktopBridge([], {}, "");
        vi.stubGlobal("window", { latestNewsDesktop: bridge });

        await expect(fetchSourceMetadataItem("hackernews")).resolves.toMatchObject({
            data: { id: "hackernews", name: expect.any(String) },
            meta: { sourceId: "hackernews", canonicalSourceId: "hackernews", redirected: false },
        });
        expect(await fetchSourceMetadata()).toMatchObject({
            data: { sources: expect.arrayContaining([expect.objectContaining({ id: "hackernews" })]) },
        });
        expect(mockMyFetch).not.toHaveBeenCalled();
    });

    it("loads dynamic source detail from the trusted desktop plugin catalog", async () => {
        const metadata = createRuntimeSourceMetadataItem({
            id: dynamicSourceId,
            name: "Desktop Dynamic",
            interval: 300_000,
            column: "tech",
            home: "https://example.com",
        });
        const bridge = createDesktopBridge([], {}, "", [metadata]);
        vi.stubGlobal("window", { latestNewsDesktop: bridge });

        await expect(fetchSourceMetadataItem(dynamicSourceId)).resolves.toMatchObject({
            data: { id: dynamicSourceId, name: "Desktop Dynamic", column: "tech" },
        });
        await expect(fetchSourceMetadata()).resolves.toMatchObject({
            data: {
                sources: expect.arrayContaining([expect.objectContaining({ id: dynamicSourceId })]),
                columns: expect.arrayContaining([
                    expect.objectContaining({ id: "tech", sourceIds: expect.arrayContaining([dynamicSourceId]) }),
                ]),
            },
        });
    });

    it("loads configured source metadata and items through the shared Web API client", async () => {
        registerRuntimeSourceCatalog([
            createRuntimeSourceMetadataItem({
                id: configuredSourceId,
                name: "Configured RSS",
                interval: 300_000,
                column: "tech",
                home: "https://feeds.example.test",
            }),
        ]);
        const metadata = createSourceMetadataResponse();
        mockMyFetch.mockResolvedValueOnce(metadata);
        const items = {
            data: {
                id: configuredSourceId,
                name: "Configured RSS",
                status: "success",
                updatedTime: 100,
                items: [{ id: "entry-1", title: "Configured headline", url: "https://publisher.example.test/1" }],
            },
            meta: {
                generatedAt: 100,
                sourceId: configuredSourceId,
                status: "success",
                itemCount: 1,
                unfilteredItemCount: 1,
            },
            errors: [],
        };
        mockMyFetch.mockResolvedValueOnce(items);

        await expect(fetchSourceMetadata()).resolves.toEqual(metadata);
        await expect(fetchSourceItemsV1(configuredSourceId)).resolves.toEqual(items);
        expect(mockMyFetch).toHaveBeenNthCalledWith(1, sourceApi.sourcesV1);
        expect(mockMyFetch).toHaveBeenNthCalledWith(2, getSourceItemsPath(configuredSourceId), { query: undefined });
    });

    it("keeps configured sources on the remote API in Electron remote mode", async () => {
        const bridge = createDesktopBridge([], {}, "https://news.example.com", [], createHealthSummary(), "remote");
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        registerRuntimeSourceCatalog([
            createRuntimeSourceMetadataItem({
                id: configuredSourceId,
                name: "Configured RSS",
                interval: 300_000,
                column: "tech",
                home: "https://feeds.example.test",
            }),
        ]);
        const metadata = createSourceMetadataResponse();
        mockMyFetch.mockResolvedValueOnce(metadata);
        const items = {
            data: {
                id: configuredSourceId,
                name: "Configured RSS",
                status: "success",
                updatedTime: 100,
                items: [{ id: "entry-1", title: "Configured headline", url: "https://publisher.example.test/1" }],
            },
            meta: {
                generatedAt: 100,
                sourceId: configuredSourceId,
                status: "success",
                itemCount: 1,
                unfilteredItemCount: 1,
            },
            errors: [],
        };
        mockMyFetch.mockResolvedValueOnce(items);

        await expect(fetchSourceMetadata()).resolves.toEqual(metadata);
        await expect(fetchSourceItemsV1(configuredSourceId)).resolves.toEqual(items);
        expect(bridge.fetchCrawlerSource).not.toHaveBeenCalled();
        expect(mockMyFetch).toHaveBeenNthCalledWith(1, sourceApi.sourcesV1);
        expect(mockMyFetch).toHaveBeenNthCalledWith(2, getSourceItemsPath(configuredSourceId), { query: undefined });
    });

    it("rejects a contradictory remote directory without switching to the desktop catalog", async () => {
        const bridge = createDesktopBridge([], {});
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        const valid = createSourceMetadataResponse();
        mockMyFetch.mockResolvedValueOnce({
            ...valid,
            meta: { ...valid.meta, sourceCount: valid.meta.sourceCount + 1 },
        });
        await expect(fetchSourceMetadata()).rejects.toThrow("来源目录响应数据异常");
        expect(bridge.listCrawlerSourceMetadata).not.toHaveBeenCalled();
        mockMyFetch.mockResolvedValueOnce(valid);
        await expect(fetchSourceMetadata()).resolves.toEqual(valid);
    });

    it("rejects internally consistent source detail for a different request", async () => {
        const bridge = createDesktopBridge([], {});
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        mockMyFetch.mockResolvedValueOnce(createSourceMetadataItemResponse({ sourceId: "weibo" }));
        await expect(fetchSourceMetadataItem("hackernews")).rejects.toThrow("来源详情响应数据异常");
        expect(bridge.listCrawlerSourceMetadata).not.toHaveBeenCalled();
        mockMyFetch.mockResolvedValueOnce(createSourceMetadataItemResponse({ sourceId: "v2ex" }));
        await expect(fetchSourceMetadataItem("v2ex")).resolves.toMatchObject({
            data: { id: "v2ex-share" },
            meta: { sourceId: "v2ex", canonicalSourceId: "v2ex-share", redirected: true },
        });
    });

    it("rejects an invalid IPC directory and retries without treating it as loaded", async () => {
        const runtime = createRuntimeSourceMetadataItem({
            id: dynamicSourceId,
            name: "Desktop source",
            interval: 300_000,
        });
        const bridge = createDesktopBridge([], {}, "", [runtime]);
        bridge.listCrawlerSourceMetadata.mockResolvedValueOnce([null] as unknown as (typeof runtime)[]);
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        await expect(fetchSourceMetadata()).rejects.toThrow();
        await expect(fetchSourceMetadata()).resolves.toMatchObject({
            data: { sources: expect.arrayContaining([expect.objectContaining({ id: dynamicSourceId })]) },
        });
        expect(bridge.listCrawlerSourceMetadata).toHaveBeenCalledTimes(2);
    });

    it("uses local source metadata after a retryable server failure, but not a client error", async () => {
        const bridge = createDesktopBridge([], {}, "https://news.example.com");
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        mockMyFetch.mockRejectedValueOnce(Object.assign(new Error("unavailable"), { status: 503 }));

        await expect(fetchSourceMetadataItem("hackernews")).resolves.toMatchObject({ data: { id: "hackernews" } });
        expect(bridge.listCrawlerSourceMetadata).toHaveBeenCalledOnce();

        const error = Object.assign(new Error("not found"), { status: 404 });
        mockMyFetch.mockRejectedValueOnce(error);
        await expect(fetchSourceMetadataItem("hackernews")).rejects.toBe(error);
        expect(bridge.listCrawlerSourceMetadata).toHaveBeenCalledOnce();
    });

    it("uses local health summaries without querying a remote host", async () => {
        const summary = createHealthSummary();
        const bridge = createDesktopBridge([], {}, "", [], summary);
        vi.stubGlobal("window", { latestNewsDesktop: bridge });

        await expect(fetchSourceHealthSummary()).resolves.toEqual(summary);
        expect(mockMyFetch).not.toHaveBeenCalled();
    });

    it("rejects a malformed successful remote health response without switching to local statistics", async () => {
        const bridge = createDesktopBridge([], {}, "https://news.example.com");
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        mockMyFetch.mockResolvedValueOnce({ data: [], meta: { totalSourceCount: 1 }, errors: [] });
        await expect(fetchSourceHealthSummary()).rejects.toThrow("来源健康统计数据异常");
        expect(bridge.getCrawlerSourceHealthSummary).not.toHaveBeenCalled();
        mockMyFetch.mockResolvedValueOnce(null);
        await expect(fetchSourceHealthSummary()).rejects.toThrow("来源健康统计数据异常");
        expect(bridge.getCrawlerSourceHealthSummary).not.toHaveBeenCalled();
    });

    it("rejects contradictory local IPC health data and never requests a remote host in local mode", async () => {
        const summary = { ...createHealthSummary(), cacheDegraded: 0 };
        const bridge = createDesktopBridge([], {}, "", [], summary);
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        await expect(fetchSourceHealthSummary()).rejects.toThrow("来源健康统计数据异常");
        expect(mockMyFetch).not.toHaveBeenCalled();
    });

    it("retains the existing auto-mode fallback for transport failure and validates the local result", async () => {
        const summary = createHealthSummary();
        const bridge = createDesktopBridge([], {}, "https://news.example.com", [], summary);
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        mockMyFetch.mockRejectedValueOnce(Object.assign(new Error("unavailable"), { status: 503 }));
        await expect(fetchSourceHealthSummary()).resolves.toEqual(summary);
        expect(bridge.getCrawlerSourceHealthSummary).toHaveBeenCalledOnce();
    });

    it("does not fall back to local health data for authorization failures", async () => {
        const bridge = createDesktopBridge(["hackernews"], { hackernews: localHackerNewsSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        const error = Object.assign(new Error("unauthorized"), { status: 401 });
        mockMyFetch.mockRejectedValue(error);

        await expect(fetchSourceHealthSummary()).rejects.toBe(error);
        expect(bridge.getCrawlerSourceHealthSummary).not.toHaveBeenCalled();
    });

    it("uses only local services in local mode, even when a remote URL is saved", async () => {
        const health = createHealthSummary();
        const localHackerNews = createSource("hackernews", "Local Hacker News headline", "local-1");
        const bridge = createDesktopBridge(
            ["hackernews"],
            { hackernews: localHackerNews },
            "https://news.example.com",
            [],
            health,
            "local"
        );
        vi.stubGlobal("window", { latestNewsDesktop: bridge });

        await expect(fetchSource({ id: "hackernews" })).resolves.toEqual(localHackerNews);
        await expect(fetchSourceItemsV1("hackernews")).resolves.toMatchObject({
            data: { id: "hackernews", items: localHackerNews.items },
        });
        await expect(fetchSourceBatchV1({ sources: ["hackernews"] })).resolves.toMatchObject({
            data: [expect.objectContaining({ id: "hackernews" })],
        });
        await expect(fetchSourceBatchV1({ sources: ["hackernews", "pcbeta-windows11"] })).resolves.toMatchObject({
            data: [expect.objectContaining({ id: "hackernews" })],
            errors: expect.arrayContaining([
                expect.objectContaining({
                    sourceId: "pcbeta-windows11",
                    message: expect.stringContaining("enabled desktop collector"),
                }),
            ]),
        });
        await expect(fetchSourceMetadataItem("hackernews")).resolves.toMatchObject({ data: { id: "hackernews" } });
        await expect(fetchSourceHealthSummary()).resolves.toEqual(health);
        await expect(fetchNewsInsights({ sources: ["hackernews", "pcbeta-windows11"] })).resolves.toMatchObject({
            data: { itemCount: 1, hotRankings: [{ title: localHackerNews.items[0].title }] },
            meta: { partial: true, omittedSourceIds: ["pcbeta-windows11"] },
        });
        await expect(fetchNewsInsights({ sources: ["hackernews"] })).resolves.toMatchObject({
            data: { sourceCount: 1 },
            meta: { requestedSourceCount: 1, resolvedSourceCount: 1, partial: false, omittedSourceIds: [] },
        });
        expect(mockMyFetch).not.toHaveBeenCalled();
    });

    it.each([
        ["missing meta", (value: ReturnType<typeof createInsightsResponse>) => ({ ...value, meta: undefined })],
        [
            "wrong resolution count",
            (value: ReturnType<typeof createInsightsResponse>) => ({
                ...value,
                meta: { ...value.meta, resolvedSourceCount: 2 },
            }),
        ],
        [
            "invalid errors",
            (value: ReturnType<typeof createInsightsResponse>) => ({
                ...value,
                errors: [{ message: null }],
            }),
        ],
        [
            "different snapshot time",
            (value: ReturnType<typeof createInsightsResponse>) => ({
                ...value,
                data: { ...value.data, generatedAt: value.data.generatedAt + 1 },
            }),
        ],
    ])("rejects a malformed successful insight response (%s) without desktop fallback", async (_name, corrupt) => {
        const bridge = createDesktopBridge(["hackernews"], { hackernews: localHackerNewsSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        mockMyFetch.mockResolvedValueOnce(corrupt(createInsightsResponse()));
        await expect(fetchNewsInsights({ sources: ["hackernews"] })).rejects.toThrow("洞察响应数据异常");
        expect(bridge.fetchCrawlerSource).not.toHaveBeenCalled();
        mockMyFetch.mockResolvedValueOnce(createInsightsResponse());
        await expect(fetchNewsInsights({ sources: ["hackernews"] })).resolves.toMatchObject({
            data: { sourceCount: 1 },
        });
        expect(mockMyFetch).toHaveBeenCalledTimes(2);
    });

    it("rejects total collection failure instead of replacing current query data", async () => {
        const bridge = createDesktopBridge(["hackernews"], { hackernews: localHackerNewsSource });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        const failed = createInsightsResponse([]);
        failed.meta = { ...failed.meta, requestedSourceCount: 1, partial: true, omittedSourceIds: ["hackernews"] };
        mockMyFetch.mockResolvedValueOnce(failed);
        await expect(fetchNewsInsights({ sources: ["hackernews"] })).rejects.toThrow("所有来源不可用");
        expect(bridge.fetchCrawlerSource).not.toHaveBeenCalled();
    });

    it("rejects a local total failure rather than reporting a fresh empty snapshot", async () => {
        const bridge = createDesktopBridge([], {}, "", [], createHealthSummary(), "local");
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        await expect(fetchNewsInsights({ sources: ["hackernews"] })).rejects.toThrow("所有来源不可用");
        expect(mockMyFetch).not.toHaveBeenCalled();
    });

    it("distinguishes resolved empty content from a missing requested source", async () => {
        const empty = createInsightsResponse([{ ...remoteSource, items: [] }]);
        mockMyFetch.mockResolvedValueOnce(empty);
        await expect(fetchNewsInsights({ sources: ["hackernews"] })).resolves.toEqual(empty);
        mockMyFetch.mockResolvedValueOnce(createInsightsResponse([]));
        await expect(fetchNewsInsights({ sources: ["hackernews"] })).rejects.toThrow("所有来源不可用");
        mockMyFetch.mockResolvedValueOnce(createInsightsResponse([]));
        await expect(fetchNewsInsights({ sources: [] })).resolves.toMatchObject({
            data: { sourceCount: 0, itemCount: 0 },
        });
    });

    it("retains shared request coalescing across a rejected response", async () => {
        mockMyFetch.mockResolvedValueOnce({ data: null });
        const first = fetchNewsInsights({ sources: ["hackernews"] });
        const second = fetchNewsInsights({ sources: ["hackernews"] });
        const results = await Promise.allSettled([first, second]);
        expect(results.map((result) => result.status)).toEqual(["rejected", "rejected"]);
        expect(mockMyFetch).toHaveBeenCalledTimes(1);
        mockMyFetch.mockResolvedValueOnce(createInsightsResponse());
        await expect(fetchNewsInsights({ sources: ["hackernews"] })).resolves.toMatchObject({
            data: { sourceCount: 1 },
        });
    });

    it("builds desktop insights from cached local headlines after a retryable remote failure", async () => {
        const cached = {
            ...createSource("hackernews", "Cached Hacker News headline", "cached-1"),
            status: "stale-cache" as const,
        };
        const bridge = createDesktopBridge(["hackernews"], { hackernews: cached });
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        mockMyFetch.mockRejectedValueOnce(Object.assign(new Error("unavailable"), { status: 503 }));

        await expect(fetchNewsInsights({ sources: ["hackernews"] })).resolves.toMatchObject({
            data: { itemCount: 1, hotRankings: [{ title: cached.items[0].title }] },
            meta: { requestedSourceCount: 1, resolvedSourceCount: 1, partial: false, omittedSourceIds: [] },
        });
        expect(mockMyFetch).toHaveBeenCalledOnce();
        expect(bridge.fetchCrawlerSource).toHaveBeenCalledWith("hackernews");
    });

    it("keeps remote mode remote when a retryable request fails", async () => {
        const bridge = createDesktopBridge(
            ["hackernews"],
            { hackernews: localHackerNewsSource },
            "https://news.example.com",
            [],
            createHealthSummary(),
            "remote"
        );
        vi.stubGlobal("window", { latestNewsDesktop: bridge });
        const error = Object.assign(new Error("bad gateway"), { status: 503 });
        mockMyFetch.mockRejectedValue(error);

        await expect(fetchSource({ id: "hackernews" })).rejects.toBe(error);
        await expect(fetchSourceBatchV1({ sources: ["hackernews"] })).rejects.toBe(error);
        await expect(fetchSourceMetadataItem("hackernews")).rejects.toBe(error);
        await expect(fetchNewsInsights({ sources: ["hackernews"] })).rejects.toBe(error);
        expect(bridge.fetchCrawlerSource).not.toHaveBeenCalled();
        expect(bridge.listCrawlerSourceMetadata).not.toHaveBeenCalled();
    });

    it("requires a remote URL when remote mode is selected", async () => {
        const bridge = createDesktopBridge(
            ["hackernews"],
            { hackernews: localHackerNewsSource },
            "",
            [],
            createHealthSummary(),
            "remote"
        );
        vi.stubGlobal("window", { latestNewsDesktop: bridge });

        await expect(fetchSource({ id: "hackernews" })).rejects.toThrow("远端模式需要配置数据源 API 地址");
        expect(mockMyFetch).not.toHaveBeenCalled();
        expect(bridge.fetchCrawlerSource).not.toHaveBeenCalled();
    });
});

function createDesktopBridge(
    sourceIds: string[],
    sources: Partial<Record<SourceID, SourceResponse>>,
    remoteUrl = "https://news.example.com",
    metadata: ReturnType<typeof createRuntimeSourceMetadataItem>[] = [],
    health = createHealthSummary(),
    mode: DesktopCollectionMode = "auto"
) {
    return {
        getNewsApiUrl: vi.fn(async () => ({ url: remoteUrl, defaultUrl: "https://news.example.com", mode })),
        listCrawlerSources: vi.fn(async () => sourceIds),
        listCrawlerSourceMetadata: vi.fn(async () => metadata),
        getCrawlerSourceHealthSummary: vi.fn(async () => health),
        fetchCrawlerSource: vi.fn(async (sourceId: string) => sources[sourceId as SourceID] ?? null),
    };
}

function createHealthSummary() {
    return {
        updatedAt: 100,
        total: 2,
        healthy: 1,
        failing: 1,
        idle: 0,
        cacheDegraded: 1,
        sources: [
            {
                id: "hackernews" as SourceID,
                name: "Hacker News",
                status: "failing" as const,
                successCount: 1,
                errorCount: 1,
                consecutiveFailures: 1,
                cacheDegraded: true,
                lastErrorAt: 100,
                lastErrorMessage: "上游请求失败",
                recentEvents: [],
            },
            {
                id: "pcbeta-windows11" as SourceID,
                name: "PCBeta",
                status: "healthy" as const,
                successCount: 1,
                errorCount: 0,
                consecutiveFailures: 0,
                cacheDegraded: false,
                recentEvents: [],
            },
        ],
    };
}

function createSource(id: SourceID, title: string, itemId: string, items?: SourceResponse["items"]): SourceResponse {
    return {
        status: "success",
        id,
        name: id,
        updatedTime: 1,
        items: items ?? [
            {
                id: itemId,
                title,
                url: "https://" + id + ".example.test/" + itemId,
            },
        ],
    };
}

function createItemsEnvelope(data: SourceResponse, filters: { since?: number; limit?: number } = {}) {
    return {
        data,
        meta: {
            generatedAt: 10,
            sourceId: data.id,
            status: data.status,
            itemCount: data.items.length,
            unfilteredItemCount: data.items.length,
            ...filters,
        },
        errors: [],
    };
}

function createBatchEnvelope(data: SourceResponse[], omittedSourceIds: SourceID[] = []) {
    const sourceIds = [...data.map((source) => source.id), ...omittedSourceIds];
    const itemCount = data.reduce((sum, source) => sum + source.items.length, 0);
    return {
        data,
        meta: {
            generatedAt: 10,
            requestedSourceCount: sourceIds.length,
            resolvedSourceCount: data.length,
            partial: omittedSourceIds.length > 0,
            omittedSourceIds,
            itemCount,
            unfilteredItemCount: itemCount,
            filters: { sourceIds, columns: [], types: [] },
        },
        errors: [],
    };
}

function createInsightsResponse(responses: SourceResponse[] = [remoteSource]) {
    const generatedAt = 1795670000000;
    return {
        data: createNewsInsights(responses, { generatedAt }),
        meta: {
            generatedAt,
            requestedSourceCount: responses.length,
            resolvedSourceCount: responses.length,
            partial: false,
            omittedSourceIds: [] as SourceID[],
        },
        errors: [],
    };
}
