import { test, expect, type Page } from "@playwright/test";

type InsightsPayload = {
    sources: string[];
    trendWindow: "24h" | "7d";
};

type InsightsResponseOptions = {
    itemCount?: number;
    partial?: boolean;
    sourceCount?: number;
    totalFailure?: boolean;
    sourceActivity?: Array<{ sourceId: string; sourceName?: string; itemCount: number }>;
    categoryShares?: Array<{
        categoryId: string;
        categoryName: string;
        itemCount: number;
        sourceCount: number;
        ratio: number;
    }>;
    topicEvents?: Array<ReturnType<typeof createTopicFixture>>;
    hotRankings?: unknown[];
    headlines?: string[];
    publicationTimes?: unknown[];
    generatedAt?: number;
    updateFrequency?: Array<{ startAt: number; endAt: number; itemCount: number; sourceCount: number }>;
    keywordTrends?: unknown;
};

type MockOptions = {
    holdFirstInsightsRequest?: boolean;
    healthGeneratedAt?: number;
    respondToInsights?: (
        payload: InsightsPayload,
        requestIndex: number
    ) => Promise<{ status?: number; body: unknown }> | { status?: number; body: unknown };
};

const firstHeadline = "固定测试响应中的首条热点";
const secondHeadline = "固定测试响应中的另一条热点";

test("keeps source choices available when a result has no source activity", async ({ page }) => {
    const mocks = await installInsightsMocks(page, {
        respondToInsights: () => ({
            body: createInsightsEnvelope({ itemCount: 0, sourceActivity: [] }),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("heading", { name: "阅读洞察", level: 1 })).toBeVisible();

    const sourceFilter = getInsightFilter(page, "来源");
    await expect(sourceFilter.locator('option[value="weibo"]')).toHaveCount(1);
    await expect(sourceFilter.locator('option[value="hackernews"]')).toHaveCount(1);
    await sourceFilter.selectOption("weibo");

    await expect.poll(() => mocks.insightsRequests.at(-1)?.sources).toEqual(["weibo"]);
    await expect(sourceFilter).toHaveValue("weibo");
});

test("resets the source filter when the content scope changes", async ({ page }) => {
    const mocks = await installInsightsMocks(page);
    await page.goto("/insights");
    await expect(page.getByRole("heading", { name: "阅读洞察", level: 1 })).toBeVisible();

    await getInsightFilter(page, "来源").selectOption("hackernews");
    await expect.poll(() => mocks.insightsRequests.at(-1)?.sources).toEqual(["hackernews"]);

    await getInsightFilter(page, "内容范围").selectOption("realtime");
    await expect(getInsightFilter(page, "来源")).toHaveValue("all");
    await expect.poll(() => mocks.insightsRequests.at(-1)?.sources).toContain("zaobao");
    expect(mocks.insightsRequests.at(-1)?.sources).not.toContain("hackernews");
});

test("changes the trend window from chart buttons and sends uncached selections", async ({ page }) => {
    const mocks = await installInsightsMocks(page);
    await page.goto("/insights");
    await expect(page.getByRole("heading", { name: "阅读洞察", level: 1 })).toBeVisible();
    await expect.poll(() => mocks.insightsRequests[0]?.trendWindow).toBe("24h");

    const controls = page.getByRole("group", { name: "趋势时间范围", exact: true });
    const sevenDays = controls.getByRole("button", { name: "7 天", exact: true });

    await sevenDays.click();
    await expect(sevenDays).toHaveAttribute("aria-pressed", "true");
    await expect(getInsightFilter(page, "时间范围")).toHaveValue("7d");
    await expect.poll(() => mocks.insightsRequests.at(-1)?.trendWindow).toBe("7d");
    const day = controls.getByRole("button", { name: "24 小时", exact: true });
    await day.click();
    await expect(day).toHaveAttribute("aria-pressed", "true");
    await expect(getInsightFilter(page, "时间范围")).toHaveValue("24h");
    await page.getByRole("button", { name: "查询", exact: true }).click();
    await expect.poll(() => mocks.insightsRequests.at(-1)?.trendWindow).toBe("24h");
});

test("uses the returned headline and shows a neutral empty state", async ({ page }) => {
    const mocks = await installInsightsMocks(page, {
        respondToInsights: (_payload, requestIndex) => ({
            body: createInsightsEnvelope(
                requestIndex === 0
                    ? { headlines: [firstHeadline, secondHeadline] }
                    : { itemCount: 0, headlines: [], sourceActivity: [] }
            ),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("heading", { name: "阅读洞察", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect(page.getByText("不表示内容增长率。")).toBeVisible();

    await getInsightFilter(page, "来源").selectOption("weibo");
    await expect.poll(() => mocks.insightsRequests.at(-1)?.sources).toEqual(["weibo"]);
    await expect(page.getByText("暂无热点", { exact: true })).toBeVisible();
    await expect(page.locator(".insights-page-status").first()).toContainText("暂无内容");
});

test("renders accurate publication labels and updates them from the shared clock", async ({ page }) => {
    const now = Date.now();
    await page.clock.install({ time: new Date(now) });
    const publishedAt = now - 5 * 60_000;
    await installInsightsMocks(page, {
        respondToInsights: () => ({
            body: createInsightsEnvelope({
                headlines: [firstHeadline, secondHeadline, "较早热点", "缺失发布时间"],
                publicationTimes: [publishedAt, now + 86_400_000, now - 2 * 86_400_000],
            }),
        }),
    });
    await page.goto("/insights");
    const first = page.locator(".insights-hot-row").filter({ hasText: firstHeadline });
    const future = page.locator(".insights-hot-row").filter({ hasText: secondHeadline });
    const older = page.locator(".insights-hot-row").filter({ hasText: "较早热点" });
    const missing = page.locator(".insights-hot-row").filter({ hasText: "缺失发布时间" });
    await expect(first.locator("time")).toHaveText("5 分钟前");
    await expect(first.locator("time")).toHaveAttribute("datetime", new Date(publishedAt).toISOString());
    await expect(future.getByText("时间未知", { exact: true })).toBeVisible();
    await expect(future.locator("time")).toHaveCount(0);
    await expect(older.locator("time")).toHaveText("2 天前");
    await expect(missing.getByRole("link", { name: "缺失发布时间", exact: true })).toBeVisible();
    await expect(missing.locator("time")).toHaveCount(0);
    await page.clock.fastForward(60_000);
    await expect(first.locator("time")).toHaveText("6 分钟前");
});

test("keeps headlines readable with malformed remote publication times", async ({ page }) => {
    await installInsightsMocks(page, {
        respondToInsights: () => ({
            body: createInsightsEnvelope({
                headlines: [firstHeadline, secondHeadline, "非整数时间", "负数时间"],
                publicationTimes: [8_640_000_000_000_001, "2026-02-30T10:00:00Z", Date.now() - 0.5, -1],
            }),
        }),
    });
    await page.goto("/insights");
    for (const title of [firstHeadline, secondHeadline, "非整数时间", "负数时间"]) {
        const row = page.locator(".insights-hot-row").filter({ hasText: title });
        await expect(row.getByRole("link", { name: title, exact: true })).toBeVisible();
        await expect(row.getByText("时间未知", { exact: true })).toBeVisible();
        await expect(row.locator("time")).toHaveCount(0);
    }
});

test("restores an old insight cache containing a bad publication time without losing other headlines", async ({
    page,
}) => {
    const publishedAt = Date.now() - 5 * 60_000;
    const mocks = await installInsightsMocks(page, {
        respondToInsights: () => ({
            body: createInsightsEnvelope({
                headlines: [firstHeadline, secondHeadline],
                publicationTimes: [publishedAt, publishedAt],
            }),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect
        .poll(() => page.evaluate(() => Boolean(localStorage.getItem("latestnews:news-reload-cache:v1"))))
        .toBe(true);
    const changed = await page.evaluate(() => {
        const key = "latestnews:news-reload-cache:v1";
        const snapshots = JSON.parse(localStorage.getItem(key)!);
        for (const snapshot of snapshots) {
            const rankings = snapshot.data?.data?.hotRankings;
            if (!Array.isArray(rankings) || rankings.length !== 2) continue;
            rankings[0].publishedAt = 8_640_000_000_000_001;
            localStorage.setItem(key, JSON.stringify(snapshots));
            return true;
        }
        return false;
    });
    expect(changed).toBe(true);
    await page.reload();
    const invalid = page.locator(".insights-hot-row").filter({ hasText: firstHeadline });
    const valid = page.locator(".insights-hot-row").filter({ hasText: secondHeadline });
    await expect(invalid.getByText("时间未知", { exact: true })).toBeVisible();
    await expect(invalid.locator("time")).toHaveCount(0);
    await expect(valid.locator("time")).toHaveAttribute("datetime", new Date(publishedAt).toISOString());
    await expect(page.locator(".insights-page-status").first()).toContainText("本地缓存");
    expect(mocks.insightsRequests).toHaveLength(1);
});

test("keeps headlines and chart visible when insight and health snapshot times are invalid", async ({ page }) => {
    await installInsightsMocks(page, {
        healthGeneratedAt: 8_640_000_000_000_001,
        respondToInsights: () => ({
            body: createInsightsEnvelope({ generatedAt: 8_640_000_000_000_001 }),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect(page.locator(".insights-page-status").first()).toContainText("更新时间未知");
    await expect(page.locator(".insights-health-meta")).toContainText("更新时间未知");
    await expect(page.getByRole("group", { name: "发布时间分布", exact: true })).toBeVisible();
});

test("isolates an out-of-range trend bucket and recovers after a valid refresh", async ({ page }) => {
    const now = Date.now();
    const invalid = { startAt: 8_640_000_000_000_001, endAt: now, itemCount: 1, sourceCount: 1 };
    const correct = { startAt: now - 3_600_000, endAt: now, itemCount: 2, sourceCount: 1 };
    const mocks = await installInsightsMocks(page, {
        respondToInsights: (_payload, index) => ({
            body: createInsightsEnvelope({ updateFrequency: [index === 0 ? invalid : correct] }),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect(page.getByText("趋势数据异常，暂不可用", { exact: true })).toBeVisible();
    await expect(page.locator(".insights-chart-metric strong")).toHaveText("—");
    await expect(page.getByRole("group", { name: "发布时间分布", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "查询", exact: true }).filter({ visible: true }).click();
    await expect(page.getByRole("group", { name: "发布时间分布", exact: true })).toBeVisible();
    await expect(page.locator(".insights-chart-metric strong")).toHaveText("2");
    await expect(page.getByText("趋势数据异常，暂不可用", { exact: true })).toHaveCount(0);
    expect(mocks.insightsRequests).toHaveLength(2);
});

test("does not display misleading counts from overlapping cached trend buckets", async ({ page }) => {
    const mocks = await installInsightsMocks(page);
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect
        .poll(() => page.evaluate(() => Boolean(localStorage.getItem("latestnews:news-reload-cache:v1"))))
        .toBe(true);
    const changed = await page.evaluate(() => {
        const key = "latestnews:news-reload-cache:v1";
        const snapshots = JSON.parse(localStorage.getItem(key) ?? "[]");
        for (const snapshot of snapshots) {
            const buckets = snapshot.data?.data?.updateFrequency;
            if (!Array.isArray(buckets) || !buckets.length) continue;
            buckets.push({ ...buckets[0] });
            localStorage.setItem(key, JSON.stringify(snapshots));
            return true;
        }
        return false;
    });
    expect(changed).toBe(true);
    await page.reload();
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect(page.locator(".insights-page-status").first()).toContainText("本地缓存");
    await expect(page.getByText("趋势数据异常，暂不可用", { exact: true })).toBeVisible();
    await expect(page.locator(".insights-chart-metric strong")).toHaveText("—");
    await expect(page.getByRole("group", { name: "发布时间分布", exact: true })).toHaveCount(0);
    expect(mocks.insightsRequests).toHaveLength(1);
});

const keywordGeneratedAt = Date.UTC(2026, 11, 17, 2);
function keywordFixture(term: string, count = 2, sourceCount = 1, window: "24h" | "7d" = "24h") {
    const width = window === "24h" ? 4 * 3_600_000 : 24 * 3_600_000;
    const length = window === "24h" ? 7 : 8;
    const offset = 8 * 3_600_000;
    const lastStart = Math.floor((keywordGeneratedAt + offset) / width) * width - offset;
    const buckets = Array.from({ length }, (_, i) => ({
        startAt: lastStart - (length - 1 - i) * width,
        endAt: lastStart - (length - 2 - i) * width,
        itemCount: i === length - 1 ? count : 0,
        sourceCount: i === length - 1 ? sourceCount : 0,
    }));
    return { term, totalCount: count, sourceCount, buckets };
}

function keywordEnvelope(keywordTrends: unknown, window: "24h" | "7d" = "24h") {
    return createInsightsEnvelope({
        generatedAt: keywordGeneratedAt,
        itemCount: 3,
        updateFrequency: keywordFixture("frequency", 2, 1, window).buckets,
        keywordTrends,
    });
}

async function openKeywordPanel(page: Page) {
    await page.getByText("补充统计", { exact: true }).click();
    return page.locator(".insights-keyword-matrix");
}

test("isolates an invalid keyword series while preserving valid series", async ({ page }) => {
    const validTrend = keywordFixture("valid-keyword");
    await installInsightsMocks(page, {
        respondToInsights: () => ({
            body: keywordEnvelope([validTrend, { ...keywordFixture("invalid-keyword"), totalCount: 9 }]),
        }),
    });
    await page.goto("/insights");
    const panel = await openKeywordPanel(page);
    const valid = panel
        .locator(".insights-keyword-cell")
        .filter({ hasText: "valid-keyword" })
        .filter({ hasNotText: "invalid-keyword" });
    const invalid = panel.locator(".insights-keyword-cell").filter({ hasText: "invalid-keyword" });
    await expect(valid.getByRole("img")).toBeVisible();
    await expect(valid).toContainText("2 次");
    await expect(invalid.getByText("趋势数据异常", { exact: true })).toBeVisible();
    await expect(invalid.getByRole("img")).toHaveCount(0);
    await expect(invalid).not.toContainText("9 次");
});

test("rejects a non-array keyword collection without crashing the insights workspace", async ({ page }) => {
    await installInsightsMocks(page, {
        respondToInsights: () => ({ body: keywordEnvelope({ term: "not-a-list" }) }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    const panel = await openKeywordPanel(page);
    await expect(panel.getByText("关键词趋势异常，暂不可用", { exact: true })).toBeVisible();
    await expect(panel.getByRole("img")).toHaveCount(0);
});

test("isolates malformed terms and duplicates beyond the keyword display limit", async ({ page }) => {
    const duplicate = keywordFixture("duplicate-term");
    await installInsightsMocks(page, {
        respondToInsights: () => ({
            body: keywordEnvelope([
                duplicate,
                null,
                { ...keywordFixture("object-term"), term: { bad: true } },
                keywordFixture("valid-one"),
                keywordFixture("valid-two"),
                keywordFixture("valid-three"),
                { ...duplicate, totalCount: 9 },
            ]),
        }),
    });
    await page.goto("/insights");
    const panel = await openKeywordPanel(page);
    await expect(panel.locator(".insights-keyword-cell")).toHaveCount(6);
    await expect(panel.getByText("趋势数据异常", { exact: true })).toHaveCount(3);
    await expect(panel.getByText("duplicate-term", { exact: true })).toHaveCount(0);
    await expect(panel.getByRole("img")).toHaveCount(3);
    await expect(panel.getByText("valid-one", { exact: true })).toBeVisible();
    await expect(panel.getByText("valid-three", { exact: true })).toBeVisible();
});

test("isolates wrong window and excessive per-bucket counts but keeps overlapping valid terms", async ({ page }) => {
    await installInsightsMocks(page, {
        respondToInsights: () => ({
            body: keywordEnvelope([
                keywordFixture("wrong-window", 2, 1, "7d"),
                keywordFixture("too-many-in-bucket", 3),
                keywordFixture("too-many-sources", 2, 2),
                keywordFixture("overlap-first"),
                keywordFixture("overlap-second"),
            ]),
        }),
    });
    await page.goto("/insights");
    const panel = await openKeywordPanel(page);
    await expect(panel.getByText("趋势数据异常", { exact: true })).toHaveCount(3);
    await expect(panel.getByRole("img")).toHaveCount(2);
    await expect(panel.getByText("overlap-first", { exact: true })).toBeVisible();
    await expect(panel.getByText("overlap-second", { exact: true })).toBeVisible();
});

test("isolates schema-valid cached keywords and restores valid terms on refresh", async ({ page }) => {
    const mocks = await installInsightsMocks(page, {
        respondToInsights: (payload, index) => ({
            body: keywordEnvelope(
                [keywordFixture(index === 0 ? "cached-keyword" : "refreshed-keyword", 2, 1, payload.trendWindow)],
                payload.trendWindow
            ),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect
        .poll(() => page.evaluate(() => Boolean(localStorage.getItem("latestnews:news-reload-cache:v1"))))
        .toBe(true);
    const changed = await page.evaluate(() => {
        const key = "latestnews:news-reload-cache:v1";
        const snapshots = JSON.parse(localStorage.getItem(key) ?? "[]");
        for (const snapshot of snapshots) {
            const trends = snapshot.data?.data?.keywordTrends;
            if (!Array.isArray(trends) || !trends.length) continue;
            trends.push({ ...trends[0] });
            localStorage.setItem(key, JSON.stringify(snapshots));
            return true;
        }
        return false;
    });
    expect(changed).toBe(true);
    await page.reload();
    await expect(page.locator(".insights-page-status").first()).toContainText("本地缓存");
    const panel = await openKeywordPanel(page);
    await expect(panel.getByText("趋势数据异常", { exact: true })).toHaveCount(2);
    await expect(panel.getByRole("img")).toHaveCount(0);
    expect(mocks.insightsRequests).toHaveLength(1);
    await page.getByRole("button", { name: "查询", exact: true }).filter({ visible: true }).click();
    await expect(panel.getByText("refreshed-keyword", { exact: true })).toBeVisible();
    await expect(panel.getByRole("img")).toHaveCount(1);
    expect(mocks.insightsRequests).toHaveLength(2);
});

test("validates cached keyword grids against the displayed window while a new window loads", async ({ page }) => {
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const mocks = await installInsightsMocks(page, {
        respondToInsights: async (payload, index) => {
            if (index === 1) {
                started.resolve();
                await release.promise;
                return { status: 503, body: { message: "unavailable" } };
            }
            return {
                body: keywordEnvelope(
                    [
                        keywordFixture(
                            payload.trendWindow === "24h" ? "day-term" : "week-term",
                            2,
                            1,
                            payload.trendWindow
                        ),
                    ],
                    payload.trendWindow
                ),
            };
        },
    });
    await page.goto("/insights");
    const panel = await openKeywordPanel(page);
    await expect(panel.getByText("day-term", { exact: true })).toBeVisible();
    await expect(panel.getByRole("img")).toHaveCount(1);
    try {
        await getInsightFilter(page, "时间范围").selectOption("7d");
        await started.promise;
        await expect(panel.getByText("day-term", { exact: true })).toBeVisible();
        await expect(panel.getByRole("img")).toHaveCount(1);
    } finally {
        release.resolve();
    }
    await expect(page.locator(".insights-page-status").first()).toContainText("更新失败");
    await expect(panel.getByText("day-term", { exact: true })).toBeVisible();
    await expect(panel.getByRole("img")).toHaveCount(1);
    await page.getByRole("button", { name: "查询", exact: true }).filter({ visible: true }).click();
    await expect(panel.getByText("week-term", { exact: true })).toBeVisible();
    await expect(panel.getByRole("img")).toHaveCount(1);
    expect(mocks.insightsRequests.map((request) => request.trendWindow)).toEqual(["24h", "7d", "7d"]);
});

test("isolates an invalid category ratio and recovers after refreshing valid counts", async ({ page }) => {
    const mocks = await installInsightsMocks(page, {
        respondToInsights: (_payload, requestIndex) => ({
            body: createInsightsEnvelope({
                itemCount: 3,
                categoryShares: [
                    {
                        categoryId: "tech",
                        categoryName: "科技",
                        itemCount: 3,
                        sourceCount: 1,
                        ratio: requestIndex === 0 ? 0.5 : 1,
                    },
                ],
            }),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await page.getByText("补充统计", { exact: true }).click();
    const category = page.locator(".insights-category-panel");
    const source = page.locator(".insights-source-panel");
    await expect(category.getByText("分类统计异常，暂不可用", { exact: true })).toBeVisible();
    await expect(category.getByRole("img")).toHaveCount(0);
    await expect(source.getByRole("link", { name: "Hacker News，3 篇" })).toBeVisible();
    await page.getByRole("button", { name: "查询", exact: true }).filter({ visible: true }).click();
    await expect(category.getByRole("img")).toBeVisible();
    await expect(category.locator(".insights-donut strong")).toHaveText("3");
    await expect(category.getByText("分类统计异常，暂不可用", { exact: true })).toHaveCount(0);
    expect(mocks.insightsRequests).toHaveLength(2);
});

test("does not display duplicated source activity in an otherwise valid snapshot", async ({ page }) => {
    await installInsightsMocks(page, {
        respondToInsights: () => ({
            body: createInsightsEnvelope({
                itemCount: 3,
                sourceActivity: [
                    { sourceId: "hackernews", sourceName: "Hacker News", itemCount: 2 },
                    { sourceId: "hackernews", sourceName: "Hacker News", itemCount: 1 },
                ],
            }),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await page.getByText("补充统计", { exact: true }).click();
    const source = page.locator(".insights-source-panel");
    await expect(source.getByText("来源统计异常，暂不可用", { exact: true })).toBeVisible();
    await expect(source.locator(".insights-source-bar-row")).toHaveCount(0);
    await expect(page.locator(".insights-category-panel").getByRole("img")).toBeVisible();
});

test("isolates inconsistent source counts restored from a fresh cache", async ({ page }) => {
    const mocks = await installInsightsMocks(page);
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect
        .poll(() => page.evaluate(() => Boolean(localStorage.getItem("latestnews:news-reload-cache:v1"))))
        .toBe(true);
    const changed = await page.evaluate(() => {
        const key = "latestnews:news-reload-cache:v1";
        const snapshots = JSON.parse(localStorage.getItem(key) ?? "[]");
        for (const snapshot of snapshots) {
            const activity = snapshot.data?.data?.sourceActivity;
            if (!Array.isArray(activity) || !activity.length) continue;
            activity[0].itemCount += 1;
            localStorage.setItem(key, JSON.stringify(snapshots));
            return true;
        }
        return false;
    });
    expect(changed).toBe(true);
    await page.reload();
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect(page.locator(".insights-page-status").first()).toContainText("本地缓存");
    await page.getByText("补充统计", { exact: true }).click();
    await expect(
        page.locator(".insights-source-panel").getByText("来源统计异常，暂不可用", { exact: true })
    ).toBeVisible();
    await expect(page.locator(".insights-category-panel").getByRole("img")).toBeVisible();
    expect(mocks.insightsRequests).toHaveLength(1);
});

test("draws count-based category segments and source bars without rounding distortion", async ({ page }) => {
    await installInsightsMocks(page, {
        respondToInsights: () => ({
            body: createInsightsEnvelope({
                itemCount: 3000,
                sourceCount: 4,
                categoryShares: [
                    { categoryId: "china", categoryName: "国内", itemCount: 1000, sourceCount: 2, ratio: 0.33 },
                    { categoryId: "tech", categoryName: "科技", itemCount: 1000, sourceCount: 1, ratio: 0.33 },
                    { categoryId: "world", categoryName: "国际", itemCount: 1000, sourceCount: 1, ratio: 0.33 },
                ],
                sourceActivity: [
                    { sourceId: "hackernews", sourceName: "Hacker News", itemCount: 1000 },
                    { sourceId: "bbc", sourceName: "BBC", itemCount: 1000 },
                    { sourceId: "weibo", sourceName: "微博", itemCount: 999 },
                    { sourceId: "zhihu", sourceName: "知乎", itemCount: 1 },
                ],
            }),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await page.getByText("补充统计", { exact: true }).click();
    const chart = page.locator(".insights-category-panel").getByRole("img");
    await expect(chart).toBeVisible();
    await expect(chart).toHaveAttribute("style", /100%\)/);
    await expect(chart).toHaveAttribute("aria-label", /国内 33%.*科技 33%.*国际 33%/);
    const small = page.locator(".insights-source-panel").getByRole("link", { name: "知乎，1 篇" });
    await expect(small.locator("i")).toHaveAttribute("style", /width: 0\.1%/);
});

function createTopicFixture(id: string, eventId = "event-v1-stable", identityStatus: string | undefined = "candidate") {
    return {
        id,
        eventId,
        identityStatus,
        title: `话题 ${id}`,
        sources: ["hackernews", "weibo"],
        sourceNames: ["Hacker News", "微博"],
        itemCount: 2,
        keywords: ["Rust"],
        items: [
            {
                id: "shared-id",
                sourceId: "hackernews",
                sourceName: "Hacker News",
                title: `${id} 报道一`,
                url: `https://example.test/${id}/a`,
            },
            {
                id: "shared-id",
                sourceId: "weibo",
                sourceName: "微博",
                title: `${id} 报道二`,
                url: `https://example.test/${id}/b`,
            },
        ],
    };
}

test("isolates inconsistent topic counts and source coverage without hiding valid peers", async ({ page }) => {
    const good = createTopicFixture("good");
    await installInsightsMocks(page, {
        respondToInsights: () => ({
            body: createInsightsEnvelope({
                itemCount: 6,
                topicEvents: [
                    { ...createTopicFixture("wrong-count"), itemCount: 9 },
                    { ...createTopicFixture("wrong-sources"), sources: ["hackernews", "hackernews"] },
                    good,
                ],
            }),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    const panel = page.locator(".insights-topic-panel");
    await expect(panel.getByText("话题数据异常，暂不可用", { exact: true })).toHaveCount(2);
    await expect(panel.getByRole("button", { name: /话题 good/ })).toHaveAttribute("aria-expanded", "true");
    await expect(panel.getByRole("link", { name: /good 报道一/ })).toBeVisible();
    await expect(panel.getByText("9 篇", { exact: false })).toHaveCount(0);
});

test("validates duplicate display IDs beyond visible rows but permits shared registered event IDs", async ({
    page,
}) => {
    const sharedEvent = "event-v1-stable";
    await installInsightsMocks(page, {
        respondToInsights: () => ({
            body: createInsightsEnvelope({
                itemCount: 12,
                topicEvents: [
                    createTopicFixture("duplicate", sharedEvent, "registered"),
                    createTopicFixture("valid-a", sharedEvent, "registered"),
                    createTopicFixture("valid-b", sharedEvent, "registered"),
                    createTopicFixture("other-c"),
                    createTopicFixture("other-d"),
                    createTopicFixture("duplicate", sharedEvent, "registered"),
                ],
            }),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    const panel = page.locator(".insights-topic-panel");
    await expect(panel.getByText("话题数据异常，暂不可用", { exact: true })).toHaveCount(1);
    await expect(panel.getByRole("button", { name: /话题 duplicate/ })).toHaveCount(0);
    await expect(panel.getByRole("button", { name: /话题 valid-a/ })).toHaveAttribute("aria-expanded", "true");
    await expect(panel.getByRole("link", { name: "查看已注册事件历史" })).toHaveAttribute(
        "href",
        "/archive?event=event-v1-stable"
    );
    await panel.getByRole("button", { name: /话题 valid-b/ }).click();
    await expect(panel.getByRole("button", { name: /话题 valid-b/ })).toHaveAttribute("aria-expanded", "true");
    await expect(panel.getByRole("button", { name: /话题 valid-a/ })).toHaveAttribute("aria-expanded", "false");
    await expect(panel.getByRole("link", { name: "查看已注册事件历史" })).toHaveAttribute(
        "href",
        "/archive?event=event-v1-stable"
    );
});

test("does not offer archive navigation for contradictory or malformed event identity claims", async ({ page }) => {
    await installInsightsMocks(page, {
        respondToInsights: () => ({
            body: createInsightsEnvelope({
                itemCount: 8,
                topicEvents: [
                    createTopicFixture("candidate-id", "candidate-v2-abc", "registered"),
                    createTopicFixture("bad-id", "bad/event", "registered"),
                    createTopicFixture("bad-status", "event-v2-ok", "invented"),
                    createTopicFixture("registered", "event-v1-stable", "registered"),
                ],
            }),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    const panel = page.locator(".insights-topic-panel");
    await expect(panel.getByText("归属信息异常，暂不可用", { exact: true })).toBeVisible();
    await expect(panel.getByRole("link", { name: "查看已注册事件历史" })).toHaveCount(0);
    await expect(panel.getByRole("link", { name: /candidate-id 报道一/ })).toBeVisible();
    for (const id of ["bad-id", "bad-status"]) {
        await panel.getByRole("button", { name: `话题 ${id} 2 篇 · 2 个来源` }).click();
        await expect(panel.getByText("归属信息异常，暂不可用", { exact: true })).toBeVisible();
        await expect(panel.getByRole("link", { name: "查看已注册事件历史" })).toHaveCount(0);
    }
    await panel.getByRole("button", { name: /话题 registered/ }).click();
    await expect(panel.getByRole("link", { name: "查看已注册事件历史" })).toHaveAttribute(
        "href",
        "/archive?event=event-v1-stable"
    );
});

test("isolates inconsistent cached topic statistics and recovers after a valid refresh", async ({ page }) => {
    const mocks = await installInsightsMocks(page, {
        respondToInsights: (_payload, index) => ({
            body: createInsightsEnvelope({
                itemCount: 4,
                topicEvents: [createTopicFixture(index === 0 ? "cached" : "refreshed"), createTopicFixture("peer")],
            }),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect
        .poll(() => page.evaluate(() => Boolean(localStorage.getItem("latestnews:news-reload-cache:v1"))))
        .toBe(true);
    const changed = await page.evaluate(() => {
        const key = "latestnews:news-reload-cache:v1";
        const snapshots = JSON.parse(localStorage.getItem(key) ?? "[]");
        for (const snapshot of snapshots) {
            const topics = snapshot.data?.data?.topicEvents;
            if (!Array.isArray(topics) || !topics.length) continue;
            topics[0].itemCount += 1;
            localStorage.setItem(key, JSON.stringify(snapshots));
            return true;
        }
        return false;
    });
    expect(changed).toBe(true);
    await page.reload();
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect(page.locator(".insights-page-status").first()).toContainText("本地缓存");
    const panel = page.locator(".insights-topic-panel");
    await expect(panel.getByText("话题数据异常，暂不可用", { exact: true })).toBeVisible();
    await expect(panel.getByRole("button", { name: /话题 peer/ })).toHaveAttribute("aria-expanded", "true");
    expect(mocks.insightsRequests).toHaveLength(1);
    await page.getByRole("button", { name: "查询", exact: true }).filter({ visible: true }).click();
    await expect(panel.getByRole("button", { name: /话题 refreshed/ })).toHaveAttribute("aria-expanded", "true");
    await expect(panel.getByText("话题数据异常，暂不可用", { exact: true })).toHaveCount(0);
    expect(mocks.insightsRequests).toHaveLength(2);
});

function createHotFixture(title: string, index: number, publishedAt?: unknown) {
    const isTech = index % 2 === 0;
    const sourceId = isTech ? "hackernews" : "weibo";
    const sourceName = isTech ? "Hacker News" : "微博";
    return {
        id: `fixture-${index + 1}`,
        rank: index + 1,
        title,
        url: `https://example.test/insights/${index + 1}`,
        sourceId,
        sourceName,
        publishedAt,
        score: 90 - index,
        sources: [sourceId],
        sourceNames: [sourceName],
        itemCount: 1,
        keywords: ["fixture"],
        signals: {
            sourceCoverage: 1,
            duplicateCount: 1,
            recencyScore: 1,
            sourceWeight: 1,
            categoryWeight: 1,
            readPenalty: 0,
            categoryDistribution: [
                {
                    categoryId: isTech ? "tech" : "china",
                    categoryName: isTech ? "科技" : "国内",
                    itemCount: 1,
                    sourceCount: 1,
                },
            ],
            rankingReason: "Static test fixture.",
        },
    };
}

test("isolates malformed ranks and ranking signals without promoting valid peers", async ({ page }) => {
    const wrongSignals = createHotFixture("错误排名信号", 1);
    await installInsightsMocks(page, {
        respondToInsights: () => ({
            body: createInsightsEnvelope({
                itemCount: 3,
                hotRankings: [
                    { ...createHotFixture("错误排名", 0), rank: 5 },
                    { ...wrongSignals, signals: { ...wrongSignals.signals, duplicateCount: 0 } },
                    createHotFixture(firstHeadline, 2),
                ],
            }),
        }),
    });
    await page.goto("/insights");
    const panel = page.locator(".insights-hot-panel");
    await expect(panel.getByText("热点数据异常，暂不可用", { exact: true })).toHaveCount(2);
    await expect(panel.getByRole("link", { name: "错误排名", exact: true })).toHaveCount(0);
    await expect(panel.getByRole("link", { name: "错误排名信号", exact: true })).toHaveCount(0);
    const valid = panel.locator(".insights-hot-row").filter({ hasText: firstHeadline });
    await expect(valid.locator(".insights-rank-badge")).toHaveText("3");
    await expect(valid.getByRole("button", { name: "收藏", exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "发布时间分布", exact: true })).toBeVisible();
});

test("guards reading actions against invalid hot rows including duplicate IDs beyond the visible limit", async ({
    page,
}) => {
    await page.context().route("https://example.test/**", (route) => route.fulfill({ body: "Fixture article" }));
    await installInsightsMocks(page, {
        respondToInsights: () => ({
            body: createInsightsEnvelope({
                itemCount: 5,
                hotRankings: [
                    createHotFixture("重复展示分组", 0),
                    createHotFixture(firstHeadline, 1),
                    { ...createHotFixture("无效链接", 2), url: "invalid" },
                    createHotFixture(secondHeadline, 3),
                    { ...createHotFixture("不可见重复分组", 4), id: "fixture-1" },
                ],
            }),
        }),
    });
    await page.goto("/insights");
    const panel = page.locator(".insights-hot-panel");
    await expect(panel.getByText("热点数据异常，暂不可用", { exact: true })).toHaveCount(2);
    await expect(panel.getByRole("button", { name: "收藏", exact: true })).toHaveCount(2);
    await expect(panel.getByText("重复展示分组", { exact: true })).toHaveCount(0);
    await expect(panel.getByText("无效链接", { exact: true })).toHaveCount(0);
    const valid = panel.locator(".insights-hot-row").filter({ hasText: firstHeadline });
    await expect(valid.locator(".insights-rank-badge")).toHaveText("2");
    await valid.getByRole("button", { name: "收藏", exact: true }).click();
    await expect(valid.getByRole("button", { name: "取消收藏", exact: true })).toHaveAttribute("aria-pressed", "true");
    await valid.locator(".insights-hot-more summary").click();
    await valid.getByRole("button", { name: "稍后读", exact: true }).click();
    await expect(valid.getByRole("button", { name: "移出稍后读", exact: true })).toBeVisible();
    await valid.locator(".insights-hot-more summary").click();
    const popupPromise = page.waitForEvent("popup");
    await valid.getByRole("link", { name: firstHeadline, exact: true }).click();
    const popup = await popupPromise;
    await popup.close();
    await page.getByRole("link", { name: "阅读历史", exact: true }).click();
    await expect(page.getByRole("heading", { name: "阅读历史", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect(page.getByText("重复展示分组", { exact: true })).toHaveCount(0);
});

test("rejects contradictory ranking order and recovers on a valid refresh", async ({ page }) => {
    const mocks = await installInsightsMocks(page, {
        respondToInsights: (_payload, index) => ({
            body: createInsightsEnvelope({
                itemCount: 2,
                hotRankings: [
                    createHotFixture(firstHeadline, 0),
                    { ...createHotFixture(secondHeadline, 1), score: index === 0 ? 100 : 90 },
                ],
            }),
        }),
    });
    await page.goto("/insights");
    const panel = page.locator(".insights-hot-panel");
    await expect(panel.getByText("热点统计异常，暂不可用", { exact: true })).toBeVisible();
    await expect(panel.getByRole("link")).toHaveCount(0);
    await expect(page.getByRole("group", { name: "发布时间分布", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "查询", exact: true }).filter({ visible: true }).click();
    await expect(panel.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect(panel.getByRole("link", { name: secondHeadline, exact: true })).toBeVisible();
    await expect(panel.getByText("热点统计异常，暂不可用", { exact: true })).toHaveCount(0);
    expect(mocks.insightsRequests).toHaveLength(2);
});

test("isolates a schema-valid cached hot row with wrong source coverage and restores it after refresh", async ({
    page,
}) => {
    const mocks = await installInsightsMocks(page, {
        respondToInsights: () => ({ body: createInsightsEnvelope({ headlines: [firstHeadline, secondHeadline] }) }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect
        .poll(() => page.evaluate(() => Boolean(localStorage.getItem("latestnews:news-reload-cache:v1"))))
        .toBe(true);
    const changed = await page.evaluate(() => {
        const key = "latestnews:news-reload-cache:v1";
        const snapshots = JSON.parse(localStorage.getItem(key) ?? "[]");
        for (const snapshot of snapshots) {
            const rows = snapshot.data?.data?.hotRankings;
            if (!Array.isArray(rows) || !rows.length) continue;
            rows[0].signals.sourceCoverage += 1;
            localStorage.setItem(key, JSON.stringify(snapshots));
            return true;
        }
        return false;
    });
    expect(changed).toBe(true);
    await page.reload();
    await expect(page.locator(".insights-page-status").first()).toContainText("本地缓存");
    const panel = page.locator(".insights-hot-panel");
    await expect(panel.getByText("热点数据异常，暂不可用", { exact: true })).toBeVisible();
    await expect(panel.getByRole("link", { name: firstHeadline, exact: true })).toHaveCount(0);
    await expect(panel.getByRole("link", { name: secondHeadline, exact: true })).toBeVisible();
    expect(mocks.insightsRequests).toHaveLength(1);
    await page.getByRole("button", { name: "查询", exact: true }).filter({ visible: true }).click();
    await expect(panel.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect(panel.getByText("热点数据异常，暂不可用", { exact: true })).toHaveCount(0);
    expect(mocks.insightsRequests).toHaveLength(2);
});

test("does not report success while pending and reports partial results", async ({ page }) => {
    const mocks = await installInsightsMocks(page, {
        holdFirstInsightsRequest: true,
        respondToInsights: (_payload, requestIndex) => ({
            body: createInsightsEnvelope({ partial: requestIndex === 0 }),
        }),
    });
    await page.goto("/insights");
    await mocks.firstInsightsRequestStarted;
    await expect(page.locator(".insights-page-status").first()).toContainText("更新中");
    await expect(page.locator(".insights-page-status").first()).not.toContainText("数据已更新");

    mocks.releaseFirstInsightsRequest();
    await expect(page.locator(".insights-page-status").first()).toContainText("部分数据");
    await expect(page.locator(".insights-page-status").first()).toContainText("更新于");

    await getInsightFilter(page, "时间范围").selectOption("7d");
    await expect.poll(() => mocks.insightsRequests.at(-1)?.trendWindow).toBe("7d");
    await expect(page.locator(".insights-page-status").first()).toContainText("数据已更新");
});

test("preserves the prior result after a filtered request fails and supports retry", async ({ page }) => {
    const mocks = await installInsightsMocks(page, {
        respondToInsights: (_payload, requestIndex) =>
            requestIndex === 1
                ? { status: 503, body: { message: "Fixture unavailable" } }
                : {
                      body: createInsightsEnvelope({
                          headlines: [requestIndex === 0 ? firstHeadline : secondHeadline],
                      }),
                  },
    });
    await page.goto("/insights");
    const oldHotItem = page.getByRole("link", { name: firstHeadline, exact: true });
    await expect(oldHotItem).toBeVisible();
    const requestsBeforeFilter = mocks.insightsRequests.length;
    await getInsightFilter(page, "来源").selectOption("weibo");
    await expect.poll(() => mocks.insightsRequests.length).toBeGreaterThan(requestsBeforeFilter);
    await expect(page.getByRole("alert")).toContainText("洞察加载失败");
    await expect(page.getByRole("alert")).toContainText(
        "当前筛选失败，以下保留全部内容 · 全部来源 · 最近 24 小时的上次结果"
    );
    await expect(page.getByRole("status").first()).toContainText("更新失败 · 显示上次范围");
    await expect(oldHotItem).toBeVisible();

    await page.getByRole("alert").getByRole("button", { name: "重试", exact: true }).click();
    await expect.poll(() => mocks.insightsRequests.length).toBeGreaterThan(1);
    await expect(page.getByRole("link", { name: secondHeadline, exact: true })).toBeVisible();
    await expect(page.getByRole("status").first()).toContainText("数据已更新");
});

test("rejects a contradictory fresh envelope, retains its cached predecessor and recovers", async ({ page }) => {
    const mocks = await installInsightsMocks(page, {
        respondToInsights: (_payload, index) => {
            const body = createInsightsEnvelope({ headlines: [index === 0 ? firstHeadline : secondHeadline] });
            if (index === 1) body.meta.resolvedSourceCount = 1;
            return { body };
        },
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await page.getByRole("button", { name: "查询", exact: true }).filter({ visible: true }).click();
    await expect(page.getByRole("alert")).toContainText("当前保留上次结果");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: secondHeadline, exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    expect(mocks.insightsRequests).toHaveLength(2);
    await page.getByRole("button", { name: "查询", exact: true }).filter({ visible: true }).click();
    await expect(page.getByRole("link", { name: secondHeadline, exact: true })).toBeVisible();
    await expect(page.getByRole("status").first()).toContainText("数据已更新");
});

test("rejects malformed error lists on the initial request and supports retry", async ({ page }) => {
    await installInsightsMocks(page, {
        respondToInsights: (_payload, index) => ({
            body: index === 0 ? { ...createInsightsEnvelope(), errors: [null] } : createInsightsEnvelope(),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("alert")).toContainText("洞察加载失败");
    await expect(page.getByRole("status").first()).toContainText("更新失败");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toHaveCount(0);
    await page.getByRole("alert").getByRole("button", { name: "重试" }).click();
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
});

test("keeps the previous chart when every source times out", async ({ page }) => {
    await installInsightsMocks(page, {
        respondToInsights: (_payload, requestIndex) => {
            return { body: createInsightsEnvelope(requestIndex === 1 ? { totalFailure: true, headlines: [] } : {}) };
        },
    });
    await page.goto("/insights");
    const oldHotItem = page.getByRole("link", { name: firstHeadline, exact: true });
    await expect(oldHotItem).toBeVisible();
    await page.getByRole("button", { name: "查询", exact: true }).filter({ visible: true }).click();
    await expect(page.getByRole("alert")).toContainText("当前保留上次结果");
    await expect(oldHotItem).toBeVisible();
});

test("preserves the 24-hour result and labels its range when a 7-day request fails", async ({ page }) => {
    const mocks = await installInsightsMocks(page, {
        respondToInsights: (_payload, requestIndex) =>
            requestIndex === 1
                ? { status: 503, body: { message: "Fixture unavailable" } }
                : {
                      body: createInsightsEnvelope({
                          headlines: [requestIndex === 0 ? firstHeadline : secondHeadline],
                      }),
                  },
    });
    await page.goto("/insights");
    const oldHotItem = page.getByRole("link", { name: firstHeadline, exact: true });
    await expect(oldHotItem).toBeVisible();
    await expect.poll(() => mocks.insightsRequests[0]?.trendWindow).toBe("24h");

    await getInsightFilter(page, "时间范围").selectOption("7d");
    await expect.poll(() => mocks.insightsRequests.at(-1)?.trendWindow).toBe("7d");
    await expect(page.getByRole("alert")).toContainText("洞察加载失败");
    await expect(page.getByRole("alert")).toContainText(
        "当前筛选失败，以下保留全部内容 · 全部来源 · 最近 24 小时的上次结果"
    );
    await expect(page.getByRole("status").first()).toContainText("更新失败 · 显示上次范围");
    await expect(oldHotItem).toBeVisible();
    await expect(page.locator(".insights-chart-snapshot-range")).toHaveText("当前图表：最近 24 小时的上次结果");
    await expect(page.locator(".insights-sr-only")).toContainText("最近 24 小时");
    await expect(getInsightFilter(page, "时间范围")).toHaveValue("7d");
    await expect(page.locator(".insights-bar-column").first()).toHaveAccessibleName(/ \d{2}:00：/);

    await page.getByRole("alert").getByRole("button", { name: "重试", exact: true }).click();
    await expect.poll(() => mocks.insightsRequests.length).toBeGreaterThan(2);
    await expect(mocks.insightsRequests.at(-1)?.trendWindow).toBe("7d");
    await expect(page.getByRole("link", { name: secondHeadline, exact: true })).toBeVisible();
    await expect(page.getByRole("status").first()).toContainText("数据已更新");
    await expect(page.locator(".insights-chart-snapshot-range")).toHaveCount(0);
});

test("preserves the same-range result after a manual refresh fails and supports retry", async ({ page }) => {
    const mocks = await installInsightsMocks(page, {
        respondToInsights: (_payload, requestIndex) =>
            requestIndex === 1
                ? { status: 503, body: { message: "Fixture unavailable" } }
                : {
                      body: createInsightsEnvelope({
                          headlines: [requestIndex === 0 ? firstHeadline : secondHeadline],
                      }),
                  },
    });
    await page.goto("/insights");
    const oldHotItem = page.getByRole("link", { name: firstHeadline, exact: true });
    await expect(oldHotItem).toBeVisible();
    await expect.poll(() => mocks.insightsRequests[0]?.trendWindow).toBe("24h");

    await page.getByRole("button", { name: "查询", exact: true }).click();
    await expect.poll(() => mocks.insightsRequests.length).toBeGreaterThan(1);
    await expect(page.getByRole("alert")).toContainText("洞察加载失败");
    await expect(page.getByRole("alert")).toContainText("当前保留上次结果");
    await expect(page.getByRole("status").first()).toContainText("更新失败 · 显示上次结果");
    await expect(oldHotItem).toBeVisible();

    await page.getByRole("alert").getByRole("button", { name: "重试", exact: true }).click();
    await expect.poll(() => mocks.insightsRequests.length).toBeGreaterThan(2);
    await expect(mocks.insightsRequests.at(-1)?.trendWindow).toBe("24h");
    await expect(page.getByRole("link", { name: secondHeadline, exact: true })).toBeVisible();
    await expect(page.getByRole("status").first()).toContainText("数据已更新");
});

test("isolates malformed global health data without crashing reading insights", async ({ page }) => {
    await installInsightsMocks(page);
    await page.route("**/api/v1/health/sources", (route) =>
        route.fulfill({
            json: {
                data: { id: "not-an-array" },
                meta: {
                    generatedAt: Date.now(),
                    totalSourceCount: 1,
                    healthyCount: 1,
                    failingCount: 0,
                    idleCount: 0,
                    cacheDegradedCount: 0,
                },
                errors: [],
            },
        })
    );
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    const panel = page.locator(".insights-health-panel");
    await expect(panel.getByText("暂时无法读取来源健康状态", { exact: true })).toBeVisible();
    await expect(panel.getByText("正常 --", { exact: true })).toBeVisible();
    await expect(panel.getByText("显示最近一次可用状态", { exact: true })).toHaveCount(0);
    await expect(panel.locator(".insights-health-source")).toHaveCount(0);
});

test("does not style an unsampled source as healthy", async ({ page }) => {
    await installInsightsMocks(page);
    await page.route("**/api/v1/health/sources", (route) =>
        route.fulfill({
            json: {
                meta: {
                    generatedAt: Date.now(),
                    totalSourceCount: 2,
                    healthyCount: 1,
                    failingCount: 0,
                    idleCount: 1,
                    cacheDegradedCount: 0,
                },
                data: [
                    {
                        id: "hackernews",
                        name: "Hacker News",
                        status: "healthy",
                        cacheDegraded: false,
                        successCount: 1,
                        errorCount: 0,
                        consecutiveFailures: 0,
                        recentEvents: [],
                    },
                    {
                        id: "weibo",
                        name: "微博",
                        status: "idle",
                        cacheDegraded: false,
                        successCount: 0,
                        errorCount: 0,
                        consecutiveFailures: 0,
                        recentEvents: [],
                    },
                ],
                errors: [],
            },
        })
    );
    await page.goto("/insights");

    const idleSource = page.locator(".insights-health-source.is-idle");
    await expect(idleSource).toContainText("未采样");
    const idleColor = await idleSource
        .locator(".insights-health-indicator")
        .evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(idleColor).toBe(
        await page
            .locator(".insights-health-legend i.is-idle")
            .evaluate((element) => getComputedStyle(element).backgroundColor)
    );
    expect(idleColor).not.toBe(
        await page
            .locator(".insights-health-source.is-healthy .insights-health-indicator")
            .evaluate((element) => getComputedStyle(element).backgroundColor)
    );
});

test("keeps later-read and favorite actions usable and persisted at 390px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installInsightsMocks(page);
    await page.goto("/insights");

    const hotRow = page.locator(".insights-hot-row").filter({ hasText: firstHeadline });
    await expect(hotRow).toBeVisible();
    const favoriteButton = hotRow.getByRole("button", { name: "收藏", exact: true });
    const moreActions = hotRow.locator(".insights-hot-more");
    await moreActions.locator("summary").click();
    const laterButton = moreActions.getByRole("button", { name: "稍后读", exact: true });
    await expect(laterButton).toBeVisible();
    await expect(favoriteButton).toBeVisible();

    await laterButton.click();
    await expect(moreActions.getByRole("button", { name: "移出稍后读", exact: true })).toBeVisible();
    await favoriteButton.click();
    await expect(hotRow.getByRole("button", { name: "取消收藏", exact: true })).toHaveAttribute("aria-pressed", "true");

    await page.reload();
    const reloadedRow = page.locator(".insights-hot-row").filter({ hasText: firstHeadline });
    const reloadedMoreActions = reloadedRow.locator(".insights-hot-more");
    await reloadedMoreActions.locator("summary").click();
    await expect(reloadedMoreActions.getByRole("button", { name: "移出稍后读", exact: true })).toBeVisible();
    await expect(reloadedRow.getByRole("button", { name: "取消收藏", exact: true })).toHaveAttribute(
        "aria-pressed",
        "true"
    );
});

test.describe("mobile insights controls", () => {
    test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

    test("exposes actual bucket counts and supports mobile filter apply", async ({ page }) => {
        const mocks = await installInsightsMocks(page);
        await page.goto("/insights");

        const firstBucket = page.getByRole("button", { name: /：1 条内容，1 个来源$/ }).first();
        await expect(firstBucket).toBeVisible();
        const touchTargets = page.locator(
            ".insights-header-theme-toggle, .insights-window-toggle button, .insights-favorite-button, .insights-hot-more > summary"
        );
        const targetSizes = await touchTargets.evaluateAll((elements) =>
            elements.map((element) => {
                const { width, height } = element.getBoundingClientRect();
                return { width, height };
            })
        );
        expect(targetSizes.every(({ width, height }) => width >= 44 && height >= 44)).toBe(true);
        await firstBucket.tap();
        await expect(page.locator(".insights-chart-detail")).toContainText("1 条 · 1 个来源");

        const filterSummary = page.locator(".insights-filter-summary");
        await filterSummary.tap();
        await expect(filterSummary).toHaveAttribute("aria-expanded", "true");
        await getInsightFilter(page, "内容范围").selectOption("realtime");
        await getInsightFilter(page, "来源").selectOption("zaobao");
        await page.getByRole("button", { name: "应用筛选", exact: true }).tap();

        await expect(filterSummary).toHaveAttribute("aria-expanded", "false");
        await expect(page.locator(".insights-filter-active")).toContainText("实时内容");
        await expect(page.locator(".insights-filter-active")).toContainText("联合早报");
        await expect.poll(() => mocks.insightsRequests.at(-1)?.sources).toEqual(["zaobao"]);
        await expect(page.getByRole("region", { name: "主要洞察" })).toBeFocused();

        await filterSummary.tap();
        await getInsightFilter(page, "内容范围").selectOption("focus");
        await page.keyboard.press("Escape");
        await expect(filterSummary).toHaveAttribute("aria-expanded", "false");
        await expect(filterSummary).toBeFocused();
        await expect(page.locator(".insights-filter-active")).toContainText("实时内容");

        await filterSummary.tap();
        await expect(getInsightFilter(page, "内容范围")).toHaveValue("realtime");
        await page.getByRole("heading", { name: "阅读洞察", exact: true }).tap();
        await expect(filterSummary).toHaveAttribute("aria-expanded", "false");

        await filterSummary.tap();
        await page.getByRole("button", { name: "重置", exact: true }).tap();
        await expect(getInsightFilter(page, "内容范围")).toHaveValue("broad");
        await expect(getInsightFilter(page, "来源")).toHaveValue("all");
        await page.keyboard.press("Escape");
        await expect(page.locator(".insights-filter-active")).toContainText("实时内容");
        await expect(page.locator(".insights-filter-active")).toContainText("联合早报");

        await filterSummary.tap();
        await expect(getInsightFilter(page, "内容范围")).toHaveValue("realtime");
        await page.getByRole("button", { name: "重置", exact: true }).tap();
        await page.getByRole("button", { name: "应用筛选", exact: true }).tap();
        await expect(page.locator(".insights-filter-active")).toContainText("全部内容");
        await expect(page.locator(".insights-filter-active")).toContainText("全部来源");
    });
});

test("reuses a fresh insight and catalog across reload, but an explicit query bypasses the cache", async ({ page }) => {
    const mocks = await installInsightsMocks(page, {
        respondToInsights: (_payload, index) => ({
            body: createInsightsEnvelope({ headlines: [index === 0 ? firstHeadline : secondHeadline] }),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    expect(mocks.insightsRequests).toHaveLength(1);
    expect(mocks.catalogRequests).toHaveLength(1);
    await expect
        .poll(() => page.evaluate(() => Boolean(localStorage.getItem("latestnews:news-reload-cache:v1"))))
        .toBe(true);
    await page.reload();
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect(page.locator(".insights-page-status").first()).toContainText("本地缓存");
    expect(mocks.insightsRequests).toHaveLength(1);
    expect(mocks.catalogRequests).toHaveLength(1);
    const reopened = await page.context().newPage();
    try {
        const reopenedMocks = await installInsightsMocks(reopened);
        await reopened.goto("/insights");
        await expect(reopened.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
        expect(reopenedMocks.insightsRequests).toHaveLength(0);
        expect(reopenedMocks.catalogRequests).toHaveLength(0);
    } finally {
        await reopened.close();
    }
    await page.getByRole("button", { name: "查询", exact: true }).filter({ visible: true }).click();
    await expect(page.getByRole("link", { name: secondHeadline, exact: true })).toBeVisible();
    expect(mocks.insightsRequests).toHaveLength(2);
    await page.reload();
    await expect(page.getByRole("link", { name: secondHeadline, exact: true })).toBeVisible();
    await expect(page.locator(".insights-page-status").first()).toContainText("本地缓存");
    expect(mocks.insightsRequests).toHaveLength(2);
});

test("reuses a successfully resolved empty insight across reload without suppressing explicit queries", async ({
    page,
}) => {
    const mocks = await installInsightsMocks(page, {
        respondToInsights: (_payload, index) => ({
            body: createInsightsEnvelope(
                index === 0 ? { itemCount: 0, headlines: [], sourceActivity: [] } : { headlines: [secondHeadline] }
            ),
        }),
    });
    await page.goto("/insights");
    await expect(page.getByText("暂无热点", { exact: true })).toBeVisible();
    await expect(page.locator(".insights-page-status").first()).toContainText("暂无内容");
    expect(mocks.insightsRequests).toHaveLength(1);
    await expect
        .poll(() =>
            page.evaluate(() => {
                const rows = JSON.parse(localStorage.getItem("latestnews:news-reload-cache:v1") ?? "[]");
                return rows.some(
                    (row: { data?: { data?: { itemCount?: number }; meta?: { resolvedSourceCount?: number } } }) =>
                        row.data?.data?.itemCount === 0 && row.data?.meta?.resolvedSourceCount === 2
                );
            })
        )
        .toBe(true);
    await page.reload();
    await expect(page.locator(".insights-page-status").first()).toContainText("暂无内容");
    await expect(page.getByText("暂无热点", { exact: true })).toBeVisible();
    expect(mocks.insightsRequests).toHaveLength(1);
    await page.getByRole("button", { name: "查询", exact: true }).filter({ visible: true }).click();
    await expect(page.getByRole("link", { name: secondHeadline, exact: true })).toBeVisible();
    expect(mocks.insightsRequests).toHaveLength(2);
});

test("does not reuse a cached ranking after the local reading filter changes", async ({ page }) => {
    const release = Promise.withResolvers<void>();
    const requested = Promise.withResolvers<void>();
    const mocks = await installInsightsMocks(page, {
        respondToInsights: async (_payload, index) => {
            if (index === 1) {
                requested.resolve();
                await release.promise;
            }
            return { body: createInsightsEnvelope({ headlines: [index === 0 ? firstHeadline : secondHeadline] }) };
        },
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await page.evaluate(() => {
        localStorage.setItem(
            "reading-history",
            JSON.stringify([
                {
                    newsId: "read",
                    title: "Already read",
                    url: "https://example.test/insights/1",
                    sourceId: "hackernews",
                    sourceName: "Hacker News",
                    readAt: Date.now(),
                },
            ])
        );
    });
    try {
        await page.reload();
        await requested.promise;
        await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toHaveCount(0);
    } finally {
        release.resolve();
    }
    await expect(page.getByRole("link", { name: secondHeadline, exact: true })).toBeVisible();
    expect(mocks.insightsRequests).toHaveLength(2);
});

test("briefly reuses a usable partial insight without persisting total failures", async ({ page }) => {
    const mocks = await installInsightsMocks(page, {
        respondToInsights: (_payload, index) => {
            return {
                body: createInsightsEnvelope(index === 0 ? { partial: true } : { totalFailure: true, headlines: [] }),
            };
        },
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await expect(page.locator(".insights-page-status").first()).toContainText("部分数据");
    expect(mocks.insightsRequests).toHaveLength(1);
    await page.getByRole("button", { name: "查询", exact: true }).filter({ visible: true }).click();
    await expect(page.getByRole("alert")).toContainText("当前保留上次结果");
    await page.reload();
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    expect(mocks.insightsRequests).toHaveLength(2);
});

test("shows an expired insight immediately while a slow revalidation runs, without blocking on the catalog", async ({
    page,
}) => {
    const release = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const mocks = await installInsightsMocks(page, {
        respondToInsights: async (_payload, index) => {
            if (index === 1) {
                started.resolve();
                await release.promise;
            }
            return { body: createInsightsEnvelope({ headlines: [index === 0 ? firstHeadline : secondHeadline] }) };
        },
    });
    await page.goto("/insights");
    await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
    await page.evaluate(() => {
        const key = "latestnews:news-reload-cache:v1";
        const rows = JSON.parse(localStorage.getItem(key)!);
        rows.forEach((row: { savedAt: number }) => {
            row.savedAt = Date.now() - 4 * 60_000;
        });
        localStorage.setItem(key, JSON.stringify(rows));
        const catalogKey = "latestnews:runtime-source-catalog";
        const catalog = JSON.parse(localStorage.getItem(catalogKey)!);
        catalog.remoteCheckedAt = Date.now() - 4 * 60_000;
        localStorage.setItem(catalogKey, JSON.stringify(catalog));
    });
    const releaseCatalog = Promise.withResolvers<void>();
    await page.route("**/api/v1/sources", async (route) => {
        await releaseCatalog.promise;
        await route.fulfill({
            json: {
                data: { sources: [], columns: [] },
                meta: { generatedAt: Date.now(), sourceCount: 0, redirectCount: 0, disabledCount: 0, columnCount: 0 },
            },
        });
    });
    try {
        await page.reload({ waitUntil: "domcontentloaded" });
        await started.promise;
        await expect(page.getByRole("link", { name: firstHeadline, exact: true })).toBeVisible();
        await expect(page.locator(".insights-page-status").first()).toContainText("更新中");
    } finally {
        releaseCatalog.resolve();
        release.resolve();
    }
    await expect(page.getByRole("link", { name: secondHeadline, exact: true })).toBeVisible();
    expect(mocks.insightsRequests).toHaveLength(2);
});

function createInsightsEnvelope(options: InsightsResponseOptions = {}) {
    const now = Date.now();
    const headlines = options.headlines ?? (options.itemCount === 0 ? [] : [firstHeadline]);
    const itemCount = options.itemCount ?? headlines.length;
    const sourceCount = options.totalFailure ? 0 : (options.sourceCount ?? (options.partial ? 1 : 2));
    const omittedSourceIds = options.totalFailure ? ["weibo", "hackernews"] : options.partial ? ["weibo"] : [];
    return {
        data: {
            generatedAt: options.generatedAt ?? now,
            sourceCount,
            itemCount,
            hotRankings:
                options.hotRankings ??
                headlines.map((title, index) => createHotFixture(title, index, options.publicationTimes?.[index])),
            topicEvents: options.topicEvents ?? [],
            wordCloud: [],
            sourceActivity:
                options.sourceActivity ??
                (itemCount ? [{ sourceId: "hackernews", sourceName: "Hacker News", itemCount }] : []),
            categoryShares:
                options.categoryShares ??
                (itemCount ? [{ categoryId: "tech", categoryName: "科技", itemCount, sourceCount: 1, ratio: 1 }] : []),
            updateFrequency: options.updateFrequency ?? [
                { startAt: now - 3_600_000, endAt: now, itemCount: 1, sourceCount: 1 },
            ],
            keywordTrends: options.keywordTrends === undefined ? [] : options.keywordTrends,
        },
        meta: {
            generatedAt: options.generatedAt ?? now,
            requestedSourceCount: sourceCount + omittedSourceIds.length,
            resolvedSourceCount: sourceCount,
            partial: omittedSourceIds.length > 0,
            omittedSourceIds,
        },
        errors: [],
    };
}

function getInsightFilter(page: Page, label: string) {
    return page.locator(".insights-filter-bar label").filter({ hasText: label }).locator("select");
}

async function installInsightsMocks(page: Page, options: MockOptions = {}) {
    const insightsRequests: InsightsPayload[] = [];
    const catalogRequests: string[] = [];
    let markFirstRequestStarted!: () => void;
    let releaseFirstRequest!: () => void;
    let heldFirstRequest = false;
    const firstInsightsRequestStarted = new Promise<void>((resolve) => {
        markFirstRequestStarted = resolve;
    });
    const firstResponseGate = new Promise<void>((resolve) => {
        releaseFirstRequest = resolve;
    });

    await page.route("**/api/**", async (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname.endsWith("/api/me")) {
            await route.fulfill({ json: { status: "unauthenticated" } });
            return;
        }
        if (pathname.endsWith("/v1/insights")) {
            const payload = route.request().postDataJSON() as InsightsPayload;
            const requestIndex = insightsRequests.push(payload) - 1;
            if (options.holdFirstInsightsRequest && requestIndex === 0) {
                heldFirstRequest = true;
                markFirstRequestStarted();
                await firstResponseGate;
            }
            const result =
                (await options.respondToInsights?.(payload, requestIndex)) ??
                ({ body: createInsightsEnvelope() } satisfies { body: unknown });
            await route.fulfill({
                status: result.status ?? 200,
                contentType: "application/json",
                body: JSON.stringify(result.body),
            });
            return;
        }
        if (pathname.endsWith("/v1/health/sources")) {
            await route.fulfill({
                json: {
                    meta: {
                        generatedAt: options.healthGeneratedAt ?? Date.now(),
                        totalSourceCount: 0,
                        healthyCount: 0,
                        failingCount: 0,
                        idleCount: 0,
                        cacheDegradedCount: 0,
                    },
                    data: [],
                    errors: [],
                },
            });
            return;
        }
        if (pathname.endsWith("/v1/sources")) {
            catalogRequests.push(pathname);
            const sources = [
                { id: "weibo", name: "微博", type: "hottest", column: "china" },
                { id: "hackernews", name: "Hacker News", type: "hottest", column: "tech" },
                { id: "zaobao", name: "联合早报", type: "realtime", column: "world" },
                { id: "v2ex-share", name: "V2EX", type: "normal", column: "tech" },
            ].map((source) => ({
                ...source,
                interval: 600_000,
                color: "slate",
                disabled: false,
            }));
            await route.fulfill({
                json: {
                    data: { sources, columns: [] },
                    meta: {
                        generatedAt: Date.now(),
                        sourceCount: sources.length,
                        redirectCount: 0,
                        disabledCount: 0,
                        columnCount: 0,
                    },
                },
            });
            return;
        }

        // Keep auth and every unrelated API request local to this fixture.
        await route.fulfill({ json: { data: [], errors: [] } });
    });

    return {
        insightsRequests,
        catalogRequests,
        firstInsightsRequestStarted,
        releaseFirstInsightsRequest: () => {
            if (heldFirstRequest) releaseFirstRequest();
        },
    };
}
