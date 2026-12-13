import type { SourceID } from "@shared/types";

import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, vi, expect, describe } from "vitest";
import { rm, mkdtemp, readFile } from "node:fs/promises";

import { generateUrlHashId } from "../server/utils/source";
import { createDynamicSourceId } from "../shared/dynamic-source-id";
import { defineCrawlerPlugin } from "../crawler-platform/sdk/plugin";
import { CrawlerPlatformError } from "../crawler-platform/core/errors";
import { normalizeCrawlerItems } from "../crawler-platform/core/output";
import { fourhouPlugin } from "../crawler-platform/plugins/4hou/plugin";
import { pcbetaPlugin } from "../crawler-platform/plugins/pcbeta/plugin";
import { juejinPlugin } from "../crawler-platform/plugins/juejin/plugin";
import { CrawlerPluginRegistry } from "../crawler-platform/core/registry";
import { createLegacyUrlHashId } from "../crawler-platform/sdk/legacy-id";
import { createNodeCrawlerHost } from "../crawler-platform/host/node-host";
import { createReplayHttp } from "../crawler-platform/testing/replay-http";
import { rssExamplePlugin } from "../crawler-platform/examples/rss/plugin";
import { anquankePlugin } from "../crawler-platform/plugins/anquanke/plugin";
import { htmlExamplePlugin } from "../crawler-platform/examples/html/plugin";
import { jsonExamplePlugin } from "../crawler-platform/examples/json/plugin";
import { parseCrawlerPluginManifest } from "../crawler-platform/sdk/manifest";
import { bundleCrawlerPlugin } from "../crawler-platform/testing/bundle-plugin";
import { hackernewsPlugin } from "../crawler-platform/plugins/hackernews/plugin";
import performanceExamplePlugin from "../crawler-platform/examples/performance/plugin";
import { createServerCrawlerPluginRuntime } from "../server/crawler-plugin-runtime.node.ts";
import { bundlePluginPackage, runPluginFixtureTests, validatePluginDirectory } from "../crawler-platform/cli";

import type { CrawlerContext, CrawlerHttpResponse } from "../crawler-platform/sdk/types";

const fixtureRoot = join(process.cwd(), "crawler-platform", "examples");

describe("crawler plugin SDK and core", () => {
    it("runs JSON, HTML, and RSS plugins from offline response replay", async () => {
        const registry = new CrawlerPluginRegistry();
        for (const plugin of [jsonExamplePlugin, htmlExamplePlugin, rssExamplePlugin]) registry.register(plugin);

        const [jsonFixture, htmlFixture, rssFixture] = await Promise.all([
            readFile(join(fixtureRoot, "json", "fixture.json"), "utf8"),
            readFile(join(fixtureRoot, "html", "fixture.html"), "utf8"),
            readFile(join(fixtureRoot, "rss", "fixture.xml"), "utf8"),
        ]);

        const jsonItems = await registry.collect(
            "org.latestnews.example-json/latest",
            createContext({ "https://json.example.test/news.json": jsonResponse(jsonFixture) })
        );
        const htmlItems = await registry.collect(
            "org.latestnews.example-html/latest",
            createContext({ "https://html.example.test/news": htmlResponse(htmlFixture) })
        );
        const rssItems = await registry.collect(
            "org.latestnews.example-rss/latest",
            createContext({ "https://rss.example.test/feed.xml": xmlResponse(rssFixture) })
        );

        expect(jsonItems).toEqual([
            {
                id: 901,
                title: "JSON headline",
                url: "https://json.example.test/story/1",
                publishedAt: "2026-10-18T09:00:00Z",
            },
        ]);
        expect(htmlItems).toEqual([
            {
                id: expect.stringMatching(/^org\.latestnews\.example-html\/latest:/),
                title: "HTML headline",
                url: "https://html.example.test/story/2",
                publishedAt: "2026-10-18T08:00:00Z",
            },
        ]);
        expect(rssItems).toEqual([
            {
                id: "rss-1",
                title: "RSS headline",
                url: "https://rss.example.test/story/3",
                publishedAt: "Sun, 18 Oct 2026 07:00:00 GMT",
            },
        ]);
        expect(registry.listSources()).toHaveLength(3);
    });

    it("preserves HN HTML submission times by matching the discussion ID", async () => {
        const registry = new CrawlerPluginRegistry();
        registry.register(hackernewsPlugin);
        const html = `<table><tr class="athing" id="123"><td class="title"><span class="titleline"><a href="https://example.test">Story A</a></span></td></tr>
        <tr><td><span class="age" title="2026-11-28T22:12:15"><a href="item?id=123">1 hour ago</a></span></td></tr>
        <tr class="athing" id="124"><td class="title"><span class="titleline"><a href="https://example.test">Story B</a></span></td></tr>
        <tr><td><span class="age" title="invalid"><a href="item?id=124">2 hours ago</a></span></td></tr>
        <tr class="athing" id="125"><td class="title"><span class="titleline"><a href="https://example.test">Story C</a></span></td></tr>
        <tr><td><span class="age" title="2026-11-28T20:19:37"><a href="item?id=999">2 hours ago</a></span></td></tr></table>`;
        const items = await registry.collect(
            "org.latestnews.hackernews/hackernews",
            createContext({
                "https://news.ycombinator.com": htmlResponse(html),
            })
        );
        expect(items.map((item) => item.publishedAt)).toEqual([
            Date.parse("2026-11-28T22:12:15Z"),
            undefined,
            undefined,
        ]);
        expect(items[0].id).toBe(await generateUrlHashId("https://news.ycombinator.com/item?id=123"));
    });

    it("runs the bundled JSON plugin artifact in the Node process host", async () => {
        const outputDirectory = await mkdtemp(join(tmpdir(), "latestnews-crawler-node-"));
        const entryPath = join(process.cwd(), "crawler-platform", "examples", "json", "plugin.ts");
        const fixture = await readFile(join(fixtureRoot, "json", "fixture.json"), "utf8");
        try {
            await bundleCrawlerPlugin(entryPath, outputDirectory);
            const host = createNodeCrawlerHost({
                timeoutMs: 5000,
                requestHandler: async (request) => {
                    expect(request.url).toBe("https://json.example.test/news.json");
                    return jsonResponse(fixture);
                },
            });
            const items = await host.collect({
                manifest: jsonExamplePlugin.manifest,
                entryPath: join(outputDirectory, "plugin.mjs"),
                sourceId: "latest",
                context: createContext({}),
            });

            expect(items).toEqual([
                {
                    id: 901,
                    title: "JSON headline",
                    url: "https://json.example.test/story/1",
                    publishedAt: "2026-10-18T09:00:00Z",
                },
            ]);
        } finally {
            await rm(outputDirectory, { recursive: true, force: true });
        }
    });

    it("receives all buffered results from concurrent Node fixture workers", async () => {
        const outputDirectory = await mkdtemp(join(tmpdir(), "latestnews-crawler-batch-"));
        const host = createNodeCrawlerHost({ timeoutMs: 10000 });
        try {
            await bundleCrawlerPlugin(join(fixtureRoot, "performance", "plugin.ts"), outputDirectory);
            for (let offset = 0; offset < 30; offset += 8) {
                const sources = performanceExamplePlugin.manifest.sources.slice(offset, offset + 8);
                const results = await Promise.all(
                    sources.map((source) =>
                        host.collect({
                            manifest: performanceExamplePlugin.manifest,
                            entryPath: join(outputDirectory, "plugin.mjs"),
                            sourceId: source.id,
                            context: createContext({}),
                        })
                    )
                );
                expect(results.every((items) => items.length === 30)).toBe(true);
            }
        } finally {
            host.dispose();
            await rm(outputDirectory, { recursive: true, force: true });
        }
    }, 20000);

    it("validates, replays fixtures, and packages JSON, HTML, and RSS plugins", async () => {
        const packages = [
            { directory: join(fixtureRoot, "json"), manifest: jsonExamplePlugin.manifest },
            { directory: join(fixtureRoot, "html"), manifest: htmlExamplePlugin.manifest },
            { directory: join(fixtureRoot, "rss"), manifest: rssExamplePlugin.manifest },
            { directory: join(fixtureRoot, "performance"), manifest: performanceExamplePlugin.manifest },
            {
                directory: join(process.cwd(), "crawler-platform", "plugins", "anquanke"),
                manifest: anquankePlugin.manifest,
            },
            {
                directory: join(process.cwd(), "crawler-platform", "plugins", "4hou"),
                manifest: fourhouPlugin.manifest,
            },
            {
                directory: join(process.cwd(), "crawler-platform", "plugins", "juejin"),
                manifest: juejinPlugin.manifest,
            },
            {
                directory: join(process.cwd(), "crawler-platform", "plugins", "hackernews"),
                manifest: hackernewsPlugin.manifest,
            },
            {
                directory: join(process.cwd(), "crawler-platform", "plugins", "pcbeta"),
                manifest: pcbetaPlugin.manifest,
            },
        ];
        for (const { directory: pluginDirectory, manifest: implementationManifest } of packages) {
            const plugin = await validatePluginDirectory(pluginDirectory);
            const manifestFile = JSON.parse(await readFile(join(pluginDirectory, "manifest.json"), "utf8"));
            const fixtureResult = await runPluginFixtureTests(pluginDirectory);

            expect(implementationManifest).toEqual({ ...manifestFile, entry: "plugin.mjs" });
            expect(manifestFile.entry).toBe("plugin.ts");
            expect(fixtureResult).toEqual({
                pluginId: plugin.manifest.id,
                casesPassed: 1,
            });
        }

        const outputParent = await mkdtemp(join(tmpdir(), "latestnews-crawler-package-"));
        const outputDirectory = join(outputParent, "json-plugin");
        try {
            const result = await bundlePluginPackage(join(fixtureRoot, "json"), outputDirectory);
            const packagedManifest = JSON.parse(await readFile(join(outputDirectory, "manifest.json"), "utf8"));
            const artifact = JSON.parse(await readFile(join(outputDirectory, "artifact.json"), "utf8"));

            expect(result.outputPath).toBe(outputDirectory);
            expect(packagedManifest.entry).toBe("plugin.mjs");
            expect(artifact).toMatchObject({
                artifactVersion: 1,
                pluginId: "org.latestnews.example-json",
                pluginVersion: "0.1.0",
                targets: ["node", "electron"],
            });
            expect(artifact.pluginSha256).toMatch(/^[a-f0-9]{64}$/);
            await expect(bundlePluginPackage(join(fixtureRoot, "json"), outputDirectory)).rejects.toThrow(
                "Output path already exists"
            );
        } finally {
            await rm(outputParent, { recursive: true, force: true });
        }
    });

    it("ignores a retired enabled FreeBuf package without blocking other source plugins", async () => {
        const directory = await mkdtemp(join(tmpdir(), "latestnews-retired-source-"));
        try {
            await bundlePluginPackage(
                join(process.cwd(), "crawler-platform", "plugins", "anquanke"),
                join(directory, "org.latestnews.anquanke")
            );
            const runtime = createServerCrawlerPluginRuntime({
                pluginDirectory: directory,
                enabledPluginIds: ["org.latestnews.freebuf", "org.latestnews.anquanke"],
                acceptedSourceIds: new Set(["anquanke"]),
                workerPath: join(process.cwd(), "crawler-platform", "runtime", "worker-entry.mjs"),
            });
            expect(runtime.listSourceIds()).toEqual(["anquanke"]);
            expect(runtime.hasSource("freebuf" as SourceID)).toBe(false);
            expect(runtime.hasSource(createDynamicSourceId("org.latestnews.freebuf", "freebuf"))).toBe(false);
            runtime.dispose();
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    });

    it("keeps an existing source ID and URL hash when a Node plugin replaces its getter", async () => {
        const sourceDirectory = join(process.cwd(), "crawler-platform", "plugins", "pcbeta");
        const outputParent = await mkdtemp(join(tmpdir(), "latestnews-crawler-node-provider-"));
        const packageDirectory = join(outputParent, "org.latestnews.pcbeta");
        const fixture = await readFile(join(sourceDirectory, "fixture.xml"), "utf8");
        const feedUrl = "https://bbs.pcbeta.com/forum.php?mod=rss&fid=563&auth=0";
        const itemUrl = "https://bbs.pcbeta.com/topic/1";
        try {
            await bundlePluginPackage(sourceDirectory, packageDirectory);
            const runtime = createServerCrawlerPluginRuntime({
                pluginDirectory: outputParent,
                enabledPluginIds: ["org.latestnews.pcbeta"],
                acceptedSourceIds: new Set(["pcbeta-windows11"]),
                workerPath: join(process.cwd(), "crawler-platform", "runtime", "worker-entry.mjs"),
                requestHandler: async (request) => {
                    expect(request.url).toBe(feedUrl);
                    expect(request.method ?? "GET").toBe("GET");
                    return { status: 200, headers: { "content-type": "application/rss+xml" }, body: fixture };
                },
            });
            const items = await runtime.fetchSource("pcbeta-windows11");
            const expectedId = await generateUrlHashId(itemUrl);

            expect(runtime.hasSource("pcbeta-windows11")).toBe(true);
            expect(runtime.listSourceIds()).toEqual(["pcbeta-windows11"]);
            expect(await createLegacyUrlHashId(itemUrl)).toBe(expectedId);
            expect(items).toEqual([
                {
                    id: expectedId,
                    title: "Windows fixture headline",
                    url: itemUrl,
                    pubDate: "Sun, 18 Oct 2026 07:00:00 GMT",
                },
            ]);
            expect(await runtime.fetchSource("unknown-source" as SourceID)).toBeUndefined();
        } finally {
            await rm(outputParent, { recursive: true, force: true });
        }
    });

    it("propagates cancellation through the Node plugin provider to its HTTP broker", async () => {
        const outputParent = await mkdtemp(join(tmpdir(), "latestnews-crawler-node-cancel-"));
        const started = Promise.withResolvers<AbortSignal>();
        const controller = new AbortController();
        let runtime: ReturnType<typeof createServerCrawlerPluginRuntime> | undefined;
        try {
            await bundlePluginPackage(join(fixtureRoot, "json"), join(outputParent, jsonExamplePlugin.manifest.id));
            runtime = createServerCrawlerPluginRuntime({
                pluginDirectory: outputParent,
                enabledPluginIds: [jsonExamplePlugin.manifest.id],
                acceptedSourceIds: new Set(),
                workerPath: join(process.cwd(), "crawler-platform", "runtime", "worker-entry.mjs"),
                requestHandler: (_request, signal) =>
                    new Promise((_resolve, reject) => {
                        started.resolve(signal);
                        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
                    }),
            });
            const id = createDynamicSourceId(jsonExamplePlugin.manifest.id, "latest");
            const pending = expect(runtime.fetchSource(id, controller.signal)).rejects.toMatchObject({
                code: "CANCELLED",
            });
            const brokerSignal = await started.promise;

            controller.abort();

            await pending;
            expect(brokerSignal.aborted).toBe(true);
        } finally {
            runtime?.dispose();
            await rm(outputParent, { recursive: true, force: true });
        }
    });

    it("registers undeclared application channels under a stable dynamic source namespace", async () => {
        const pluginDirectory = join(fixtureRoot, "json");
        const outputParent = await mkdtemp(join(tmpdir(), "latestnews-crawler-dynamic-node-"));
        const packageDirectory = join(outputParent, "org.latestnews.example-json");
        const fixture = await readFile(join(pluginDirectory, "fixture.json"), "utf8");
        const sourceId = createDynamicSourceId("org.latestnews.example-json", "latest");
        try {
            await bundlePluginPackage(pluginDirectory, packageDirectory);
            const runtime = createServerCrawlerPluginRuntime({
                pluginDirectory: outputParent,
                enabledPluginIds: ["org.latestnews.example-json"],
                acceptedSourceIds: new Set(["pcbeta-windows11"]),
                workerPath: join(process.cwd(), "crawler-platform", "runtime", "worker-entry.mjs"),
                requestHandler: async (request) => {
                    expect(request.url).toBe("https://json.example.test/news.json");
                    return { status: 200, headers: { "content-type": "application/json" }, body: fixture };
                },
            });

            expect(runtime.hasSource(sourceId)).toBe(true);
            expect(runtime.listSourceIds()).toEqual([sourceId]);
            expect(runtime.listSources()).toEqual([
                {
                    id: sourceId,
                    pluginId: "org.latestnews.example-json",
                    pluginVersion: "0.1.0",
                    name: "Latest",
                    interval: 300_000,
                    column: "tech",
                    title: "示例 JSON",
                    desc: "展示如何声明运行时来源信息。",
                    home: "https://json.example.test",
                },
            ]);
            expect(await runtime.fetchSource(sourceId)).toEqual([
                {
                    id: 901,
                    title: "JSON headline",
                    url: "https://json.example.test/story/1",
                    pubDate: "2026-10-18T09:00:00Z",
                },
            ]);
            expect(await runtime.fetchSource("ext.org.latestnews.example-json.unknown" as SourceID)).toBeUndefined();
            expect(await runtime.fetchSource("ext.org.latestnews.other.latest" as SourceID)).toBeUndefined();
        } finally {
            await rm(outputParent, { recursive: true, force: true });
        }
    });

    it("registers an RSS channel without a static application source entry", async () => {
        const pluginDirectory = join(fixtureRoot, "rss");
        const outputParent = await mkdtemp(join(tmpdir(), "latestnews-crawler-dynamic-rss-"));
        const packageDirectory = join(outputParent, rssExamplePlugin.manifest.id);
        const fixture = await readFile(join(pluginDirectory, "fixture.xml"), "utf8");
        const sourceId = createDynamicSourceId(rssExamplePlugin.manifest.id, "latest");
        try {
            await bundlePluginPackage(pluginDirectory, packageDirectory);
            const runtime = createServerCrawlerPluginRuntime({
                pluginDirectory: outputParent,
                enabledPluginIds: [rssExamplePlugin.manifest.id],
                acceptedSourceIds: new Set(["pcbeta-windows11"]),
                workerPath: join(process.cwd(), "crawler-platform", "runtime", "worker-entry.mjs"),
                requestHandler: async (request) => {
                    expect(request.url).toBe("https://rss.example.test/feed.xml");
                    return { status: 200, headers: { "content-type": "application/rss+xml" }, body: fixture };
                },
            });

            expect(runtime.listSourceIds()).toEqual([sourceId]);
            expect(runtime.listSources()).toMatchObject([
                { id: sourceId, name: "Latest", interval: 900_000, type: "realtime" },
            ]);
            expect(await runtime.fetchSource(sourceId)).toEqual([
                {
                    id: "rss-1",
                    title: "RSS headline",
                    url: "https://rss.example.test/story/3",
                    pubDate: "Sun, 18 Oct 2026 07:00:00 GMT",
                },
            ]);
        } finally {
            await rm(outputParent, { recursive: true, force: true });
        }
    });

    it("rejects unsafe manifests before registration", () => {
        expect(() =>
            parseCrawlerPluginManifest({
                ...jsonExamplePlugin.manifest,
                entry: "../escape.mjs",
            })
        ).toThrowError(CrawlerPlatformError);
        expect(() =>
            parseCrawlerPluginManifest({
                ...jsonExamplePlugin.manifest,
                permissions: { network: [{ origin: "https://json.example.test/private", methods: ["GET"] }] },
            })
        ).toThrowError(CrawlerPlatformError);
        expect(() =>
            parseCrawlerPluginManifest({
                ...jsonExamplePlugin.manifest,
                sources: [...jsonExamplePlugin.manifest.sources, jsonExamplePlugin.manifest.sources[0]],
            })
        ).toThrowError(CrawlerPlatformError);
        const legacyManifest = Object.fromEntries(
            Object.entries(jsonExamplePlugin.manifest).filter(([key]) => key !== "limits")
        );
        expect(parseCrawlerPluginManifest(legacyManifest).limits).toEqual(jsonExamplePlugin.manifest.limits);
        expect(
            parseCrawlerPluginManifest({
                ...jsonExamplePlugin.manifest,
                permissions: {
                    network: [{ origin: "https://json.example.test/", methods: ["GET"] }],
                },
            }).permissions.network[0]?.origin
        ).toBe("https://json.example.test");
        expect(() =>
            parseCrawlerPluginManifest({
                ...jsonExamplePlugin.manifest,
                limits: {
                    ...jsonExamplePlugin.manifest.limits,
                    maxResponseBytes: 4096,
                    maxResponseBytesPerRun: 2048,
                },
            })
        ).toThrowError(CrawlerPlatformError);
    });

    it("deep-freezes the manifest so runtime code cannot widen its limits", () => {
        const plugin = defineCrawlerPlugin(
            { ...jsonExamplePlugin.manifest, id: "org.latestnews.example-frozen" },
            {
                async collect() {
                    return [];
                },
            }
        );

        expect(Object.isFrozen(plugin.manifest)).toBe(true);
        expect(Object.isFrozen(plugin.manifest.limits)).toBe(true);
        expect(() => {
            plugin.manifest.limits.maxRequestsPerRun = 64;
        }).toThrow();
    });

    it("rejects registry entries without a collect function", () => {
        const registry = new CrawlerPluginRegistry();
        expect(() => registry.register({ manifest: jsonExamplePlugin.manifest } as never)).toThrowError(
            expect.objectContaining({ code: "INVALID_PLUGIN" })
        );
    });

    it("rejects duplicate plugin IDs and requests outside declared origins", async () => {
        const registry = new CrawlerPluginRegistry();
        registry.register(jsonExamplePlugin);
        expect(() => registry.register(jsonExamplePlugin)).toThrowError(CrawlerPlatformError);

        const manifest = {
            ...jsonExamplePlugin.manifest,
            id: "org.latestnews.example-denied",
        };
        const deniedPlugin = defineCrawlerPlugin(manifest, {
            async collect(context) {
                return context.http.request({ url: "https://outside.example.test/news.json" });
            },
        });
        registry.register(deniedPlugin);

        await expect(registry.collect("org.latestnews.example-denied/latest", createContext({}))).rejects.toMatchObject(
            { code: "NETWORK_PERMISSION_DENIED" }
        );
    });

    it("rejects a plugin from a host it does not declare", async () => {
        const host = createNodeCrawlerHost();
        await expect(
            Promise.resolve().then(() =>
                host.collect({
                    manifest: { ...jsonExamplePlugin.manifest, targets: ["electron"] },
                    entryPath: "unused.mjs",
                    sourceId: "latest",
                    context: createContext({}),
                })
            )
        ).rejects.toMatchObject({ code: "TARGET_UNSUPPORTED" });
    });

    it("applies the same network budgets to the in-process registry", async () => {
        const registry = new CrawlerPluginRegistry();
        const manifest = {
            ...jsonExamplePlugin.manifest,
            id: "org.latestnews.example-registry-budget",
            limits: {
                ...jsonExamplePlugin.manifest.limits,
                maxRequestsPerRun: 1,
            },
        };
        const plugin = defineCrawlerPlugin(manifest, {
            async collect(context) {
                await context.http.request({ url: "https://json.example.test/news.json" });
                return context.http.request({ url: "https://json.example.test/news.json" });
            },
        });
        registry.register(plugin);

        await expect(
            registry.collect(
                "org.latestnews.example-registry-budget/latest",
                createContext({
                    "https://json.example.test/news.json": jsonResponse("{}"),
                })
            )
        ).rejects.toMatchObject({ code: "RESOURCE_LIMIT" });
    });

    it("cancels and times out in-process plugins using the manifest execution budget", async () => {
        const registry = new CrawlerPluginRegistry();
        const controller = new AbortController();
        let observedSignal: AbortSignal | undefined;
        const manifest = {
            ...jsonExamplePlugin.manifest,
            id: "org.latestnews.example-registry-timeout",
            limits: { ...jsonExamplePlugin.manifest.limits, maxExecutionMs: 1000 },
        };
        const plugin = defineCrawlerPlugin(manifest, {
            async collect(context) {
                observedSignal = context.signal;
                await new Promise<void>(() => undefined);
                return [];
            },
        });
        registry.register(plugin);

        const cancelled = registry.collect("org.latestnews.example-registry-timeout/latest", {
            ...createContext({}),
            signal: controller.signal,
        });
        controller.abort();
        await expect(cancelled).rejects.toMatchObject({ code: "CANCELLED" });
        expect(observedSignal?.aborted).toBe(true);

        vi.useFakeTimers();
        try {
            const timedOut = registry.collect("org.latestnews.example-registry-timeout/latest", createContext({}));
            const timeoutExpectation = expect(timedOut).rejects.toMatchObject({ code: "TIMEOUT" });
            await vi.advanceTimersByTimeAsync(1000);
            await timeoutExpectation;
        } finally {
            vi.useRealTimers();
        }
    });

    it("deduplicates canonical URLs and enforces output limits", () => {
        const sourceKey = "org.latestnews.example-json/latest" as const;
        expect(
            normalizeCrawlerItems(
                [
                    { title: "First", url: "https://news.example.test/a?utm_source=x" },
                    { title: "Duplicate", url: "https://news.example.test/a#comments" },
                ],
                { sourceKey }
            )
        ).toHaveLength(1);

        expect(() => normalizeCrawlerItems([{ title: "Bad", url: "javascript:alert(1)" }], { sourceKey })).toThrowError(
            CrawlerPlatformError
        );
        expect(() =>
            normalizeCrawlerItems([{ title: "Large ".repeat(20), url: "https://news.example.test/" }], {
                sourceKey,
                maxBytes: 16,
            })
        ).toThrowError(/exceeds the 16-byte limit/);
    });
});

function createContext(fixtures: Readonly<Record<string, CrawlerHttpResponse>>): CrawlerContext {
    const replay = createReplayHttp(fixtures);
    return {
        signal: new AbortController().signal,
        now: () => Date.UTC(2026, 9, 18),
        http: { request: replay.request },
    };
}

function jsonResponse(body: string): CrawlerHttpResponse {
    return { status: 200, headers: { "content-type": "application/json" }, body };
}

function htmlResponse(body: string): CrawlerHttpResponse {
    return { status: 200, headers: { "content-type": "text/html" }, body };
}

function xmlResponse(body: string): CrawlerHttpResponse {
    return { status: 200, headers: { "content-type": "application/rss+xml" }, body };
}
