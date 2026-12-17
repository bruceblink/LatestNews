import type { Page } from "@playwright/test";

import { test, expect } from "@playwright/test";

const sourceId = "ext.config.rss-feed";
const fixtureItem = {
    id: "configured-rss-1",
    title: "Configured RSS fixture headline",
    url: "https://publisher.example.test/configured/1",
    pubDate: "2026-11-06T08:00:00.000Z",
};
const catalogStorageKey = "latestnews:runtime-source-catalog";
const desktopSourceId = "ext.org.latestnews.test.latest";
const remoteSource = {
    id: sourceId,
    name: "Cached remote RSS",
    interval: 300_000,
    color: "primary",
    type: "normal",
    disabled: false,
};
const desktopSource = { ...remoteSource, id: desktopSourceId, name: "Cached desktop RSS" };

for (const failedSide of ["remote", "desktop"] as const) {
    test(`keeps the saved ${failedSide} directory when only the other directory responds`, async ({ page }) => {
        await installConfiguredSourceMocks(page);
        if (failedSide === "remote") await page.route("**/api/v1/sources", (route) => route.abort());
        else await page.route("**/api/v1/sources", (route) => route.fulfill({ json: catalogEnvelope([]) }));
        await page.addInitScript(
            ({ storageKey, remote, desktop, failDesktop }) => {
                localStorage.setItem(
                    storageKey,
                    JSON.stringify({ remote: [remote], desktop: [desktop], unassigned: [] })
                );
                localStorage.setItem(
                    "metadata",
                    JSON.stringify({ data: { focus: [remote.id, desktop.id] }, updatedTime: 1 })
                );
                Object.defineProperty(window, "latestNewsDesktop", {
                    value: {
                        listCrawlerSourceMetadata: () =>
                            failDesktop ? Promise.reject(new Error("offline")) : Promise.resolve([]),
                    },
                });
            },
            {
                storageKey: catalogStorageKey,
                remote: remoteSource,
                desktop: desktopSource,
                failDesktop: failedSide === "desktop",
            }
        );

        await page.goto("/c/focus");
        for (const [side, source] of [
            ["remote", remoteSource],
            ["desktop", desktopSource],
        ] as const) {
            const card = page
                .locator(".news-card")
                .filter({ has: page.getByRole("link", { name: source.name, exact: true }) });
            await expect(card).toBeVisible();
            await expect(card.getByText("已停用", { exact: true })).toHaveCount(side === failedSide ? 0 : 1);
        }
    });
}

test("preserves a saved dynamic source when a successful directory contains an invalid row", async ({ page }) => {
    await installConfiguredSourceMocks(page);
    let validEmpty = false;
    await page.route("**/api/v1/sources", (route) =>
        route.fulfill({
            json: {
                data: { sources: validEmpty ? [] : [null], columns: [] },
                meta: {
                    generatedAt: Date.now(),
                    sourceCount: validEmpty ? 0 : 1,
                    redirectCount: 0,
                    disabledCount: 0,
                    columnCount: 0,
                },
            },
        })
    );
    await page.addInitScript(
        ({ key, source }) => {
            if (!localStorage.getItem(key))
                localStorage.setItem(key, JSON.stringify({ remote: [source], desktop: [], unassigned: [] }));
            localStorage.setItem("metadata", JSON.stringify({ data: { focus: [source.id] }, updatedTime: 1 }));
        },
        { key: catalogStorageKey, source: remoteSource }
    );
    await page.goto("/c/focus");
    const card = page
        .locator(".news-card")
        .filter({ has: page.getByRole("link", { name: remoteSource.name, exact: true }) });
    await expect(card).toBeVisible();
    const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), catalogStorageKey);
    expect(saved.remote[0].disabled).toBe(false);
    expect(saved.remoteCheckedAt).toBeUndefined();
    await expect(card.getByText("已停用", { exact: true })).toHaveCount(0);
    validEmpty = true;
    await page.reload();
    await expect(card.getByText("已停用", { exact: true })).toBeVisible();
});

test("shows a saved follow and discovery entry when the catalog arrives after the first render", async ({ page }) => {
    const releaseCatalog = Promise.withResolvers<void>();
    await installConfiguredSourceMocks(page);
    await page.route("**/api/v1/sources", async (route) => {
        await releaseCatalog.promise;
        await route.fulfill({ json: catalogEnvelope([remoteSource]) });
    });
    await page.addInitScript((id) => {
        localStorage.setItem("metadata", JSON.stringify({ data: { focus: [id] }, updatedTime: 1 }));
    }, sourceId);
    await page.goto("/c/focus", { waitUntil: "commit" });
    await expect(page.getByRole("heading", { name: "我的关注", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: remoteSource.name, exact: true })).toHaveCount(0);
    releaseCatalog.resolve();
    await expect(page.getByRole("link", { name: remoteSource.name, exact: true })).toBeVisible();
    await page.getByRole("button", { name: "打开搜索", exact: true }).click();
    await page.getByRole("combobox").fill(remoteSource.name);
    await expect(page.getByRole("option", { name: remoteSource.name, exact: true })).toBeVisible();
});

test("opens the workspace with cached sources when desktop metadata stalls", async ({ page }) => {
    await installConfiguredSourceMocks(page);
    await page.route("**/api/v1/sources", (route) => route.abort());
    await page.addInitScript((id) => {
        localStorage.setItem(
            "latestnews:runtime-source-catalog",
            JSON.stringify([
                {
                    id,
                    name: "Cached configured RSS",
                    interval: 300_000,
                    color: "primary",
                    type: "normal",
                    disabled: false,
                },
            ])
        );
        localStorage.setItem("metadata", JSON.stringify({ data: { focus: [id] }, action: "manual", updatedTime: 1 }));
        Object.defineProperty(window, "latestNewsDesktop", {
            value: { listCrawlerSourceMetadata: () => new Promise(() => {}) },
        });
    }, sourceId);

    await page.goto("/c/focus", { waitUntil: "commit" });

    await expect(page.getByRole("heading", { level: 1, name: "我的关注" })).toBeVisible({ timeout: 7_000 });
    await expect(page.getByRole("link", { name: "Cached configured RSS", exact: true })).toBeVisible();
});

test("reads a configured source through detail, saved state, and history", async ({ page }) => {
    await installConfiguredSourceMocks(page);
    await page.goto(`/source/${sourceId}`);

    await expect(page.getByRole("heading", { name: "Configured RSS", level: 1 })).toBeVisible();
    const itemLink = page.getByRole("link", { name: new RegExp(fixtureItem.title) });
    await expect(itemLink).toBeVisible();

    await page.getByRole("button", { name: "稍后读", exact: true }).click();
    await page.getByRole("button", { name: "收藏", exact: true }).click();
    await expect(page.getByRole("button", { name: "移出稍后读", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "取消收藏", exact: true })).toBeVisible();

    const popupPromise = page.waitForEvent("popup");
    await itemLink.click();
    await (await popupPromise).close();
    await expect(itemLink).toContainText("已读");

    await page.goto("/history");
    await expect(page.getByText(fixtureItem.title, { exact: true })).toBeVisible();
    await page
        .locator(".history-tabs")
        .getByRole("button", { name: /稍后读/ })
        .click();
    await expect(page.getByText(fixtureItem.title, { exact: true })).toBeVisible();
    await page.locator(".history-tabs").getByRole("button", { name: /收藏/ }).click();
    await expect(page.getByText(fixtureItem.title, { exact: true })).toBeVisible();
});

async function installConfiguredSourceMocks(page: Page) {
    await page.route("**/api/**", async (route) => {
        const url = new URL(route.request().url());
        const { pathname } = url;

        if (pathname.endsWith("/v1/health/sources")) {
            await route.fulfill({
                json: {
                    meta: {
                        generatedAt: Date.now(),
                        totalSourceCount: 1,
                        healthyCount: 1,
                        failingCount: 0,
                        idleCount: 0,
                        cacheDegradedCount: 0,
                    },
                    data: [
                        {
                            id: sourceId,
                            name: "Configured RSS",
                            status: "healthy",
                            successCount: 1,
                            errorCount: 0,
                            consecutiveFailures: 0,
                            cacheDegraded: false,
                            lastDurationMs: 12,
                            lastSuccessAt: Date.now(),
                            lastItemCount: 1,
                            recentEvents: [],
                        },
                    ],
                    errors: [],
                },
            });
            return;
        }

        if (pathname.endsWith("/v1/sources")) {
            await route.fulfill({
                json: {
                    data: {
                        sources: [
                            {
                                id: sourceId,
                                name: "Configured RSS",
                                interval: 300_000,
                                color: "primary",
                                type: "normal",
                                disabled: false,
                                column: "tech",
                            },
                        ],
                        columns: [{ id: "tech", name: "科技", sourceIds: [sourceId] }],
                    },
                    meta: {
                        generatedAt: Date.now(),
                        sourceCount: 1,
                        redirectCount: 0,
                        disabledCount: 0,
                        columnCount: 1,
                    },
                },
            });
            return;
        }

        if (pathname.endsWith(`/v1/sources/${sourceId}`)) {
            await route.fulfill({
                json: {
                    data: {
                        id: sourceId,
                        name: "Configured RSS",
                        interval: 300_000,
                        color: "primary",
                        type: "normal",
                        disabled: false,
                        column: "tech",
                        home: "https://feeds.example.test",
                    },
                    meta: {
                        generatedAt: Date.now(),
                        sourceId,
                        canonicalSourceId: sourceId,
                        redirected: false,
                    },
                    errors: [],
                },
            });
            return;
        }

        if (pathname.endsWith(`/v1/sources/${sourceId}/items`)) {
            await route.fulfill({
                json: {
                    data: {
                        status: "success",
                        id: sourceId,
                        name: "Configured RSS",
                        updatedTime: Date.now(),
                        items: [fixtureItem],
                    },
                    meta: {
                        generatedAt: Date.now(),
                        sourceId,
                        status: "success",
                        itemCount: 1,
                        unfilteredItemCount: 1,
                        ...(url.searchParams.has("limit") ? { limit: Number(url.searchParams.get("limit")) } : {}),
                    },
                    errors: [],
                },
            });
            return;
        }

        await route.fulfill({ json: { data: [], errors: [] } });
    });
}

function catalogEnvelope(sources: (typeof remoteSource)[]) {
    return {
        data: { sources, columns: [] },
        meta: {
            generatedAt: Date.now(),
            sourceCount: sources.length,
            redirectCount: 0,
            disabledCount: sources.filter((source) => source.disabled).length,
            columnCount: 0,
        },
    };
}
