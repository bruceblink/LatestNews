import type { Page, ElectronApplication } from "@playwright/test";

import { tmpdir } from "node:os";
import { join } from "node:path";
import { rm, mkdtemp, readFile } from "node:fs/promises";
import { test, expect, _electron } from "@playwright/test";

import { builtinCrawlerPlugins } from "../crawler-platform/builtin-plugins";

let electronApp: ElectronApplication;
let page: Page;
let userDataDirectory: string;

test.beforeAll(async () => {
    userDataDirectory = await mkdtemp(join(tmpdir(), "latestnews-playwright-electron-"));
    const env = { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: "true" };
    delete env.LATESTNEWS_CRAWLER_PLUGIN_DIR;
    electronApp = await _electron.launch({
        args: [
            "--no-sandbox",
            `--user-data-dir=${userDataDirectory}`,
            ...(process.env.LATESTNEWS_ELECTRON_PACKAGED_TEST === "1" ? [] : ["."]),
        ],
        env,
        executablePath: process.env.LATESTNEWS_ELECTRON_EXECUTABLE,
        timeout: 60_000,
    });
    page = await electronApp.firstWindow();
    await page.waitForLoadState("load");
});

test("keeps the native menu bar removed after pressing Alt", async () => {
    const before = await electronApp.evaluate(({ Menu, BrowserWindow }) => ({
        hasApplicationMenu: Menu.getApplicationMenu() !== null,
        windows: BrowserWindow.getAllWindows().map((window) => ({
            menuVisible: window.isMenuBarVisible(),
            autoHide: window.isMenuBarAutoHide(),
        })),
    }));
    expect(before.hasApplicationMenu).toBe(false);
    expect(before.windows.length).toBeGreaterThan(0);
    expect(before.windows.every((window) => !window.menuVisible && window.autoHide)).toBe(true);
    await page.keyboard.press("Alt");
    const after = await electronApp.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map((window) => window.isMenuBarVisible())
    );
    expect(after.every((visible) => !visible)).toBe(true);
});

test("installs and discovers all bundled sources in a fresh desktop profile", async () => {
    const [sourceIds, metadata, health] = await page.evaluate(async () =>
        Promise.all([
            window.latestNewsDesktop?.listCrawlerSources?.(),
            window.latestNewsDesktop?.listCrawlerSourceMetadata?.(),
            window.latestNewsDesktop?.getCrawlerSourceHealthSummary?.(),
        ])
    );
    expect(sourceIds?.sort()).toEqual(["4hou", "anquanke", "hackernews", "juejin", "pcbeta-windows11"]);
    expect(metadata).toBeInstanceOf(Array);
    expect(health).toMatchObject({ total: 5, healthy: 0, failing: 0, idle: 5 });
    expect(health?.sources.every((source) => source.status === "idle")).toBe(true);
    const pluginRoot = join(userDataDirectory, "crawler-plugins");
    const settings = JSON.parse(await readFile(join(pluginRoot, "enabled.json"), "utf8"));
    expect(settings.enabledPluginIds.sort()).toEqual(builtinCrawlerPlugins.map((plugin) => plugin.id).sort());
    for (const plugin of builtinCrawlerPlugins) {
        const active = JSON.parse(await readFile(join(pluginRoot, "packages", plugin.id, "active.json"), "utf8"));
        expect(active.activeVersion).toBeTruthy();
    }
});

test.afterAll(async () => {
    try {
        await closeElectronApp();
    } finally {
        if (userDataDirectory) {
            await rm(userDataDirectory, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
        }
    }
});

async function closeElectronApp() {
    if (!electronApp) return;
    let electronProcess;
    try {
        electronProcess = electronApp.process();
    } catch {
        return;
    }
    const closeEvent = new Promise<void>((resolveClosed) => electronApp.once("close", resolveClosed));
    await electronApp.evaluate(({ app }) => app.quit()).catch(() => undefined);
    const closedGracefully = await Promise.race([
        closeEvent.then(() => true),
        new Promise<boolean>((resolveClosed) => setTimeout(() => resolveClosed(false), 5000)),
    ]);
    if (!closedGracefully) {
        // Xvfb can leave app.quit waiting on a hidden window; force the test process to finish cleanup.
        await electronApp.evaluate(({ app }) => app.exit(0)).catch(() => undefined);
    }
    if (electronProcess.exitCode === null) {
        if (process.platform === "win32") {
            electronProcess.kill();
        } else if (electronProcess.pid) {
            try {
                process.kill(-electronProcess.pid, "SIGKILL");
            } catch {
                electronProcess.kill("SIGKILL");
            }
        }
    }
    // Playwright removes the process from its graceful-close set only after all stdio pipes close.
    electronProcess.stdout?.destroy();
    electronProcess.stderr?.destroy();
    for (const stream of electronProcess.stdio.slice(3)) stream?.destroy();
    await Promise.race([closeEvent, new Promise<void>((resolveClosed) => setTimeout(resolveClosed, 1000))]);
    // Playwright 1.64 can leave its Electron channel open after the final process exits.
    (electronApp as unknown as { _connection?: { close: (cause?: string) => void } })._connection?.close(
        "Electron E2E process closed."
    );
}

test("opens the shared settings route in the Electron renderer", async () => {
    await page.goto("app://bundle/settings");

    await expect(page.getByRole("heading", { name: "设置", level: 1 })).toBeVisible();
    await expect(page.getByLabel("数据源 API URL")).toHaveValue(/^https?:\/\//);
    await expect(page.getByLabel("采集模式")).toHaveValue("auto");
    await expect(page.getByLabel("关闭窗口后保留托盘并刷新本地来源")).not.toBeChecked();

    const settings = await page.evaluate(() => window.latestNewsDesktop?.getNewsApiUrl?.());
    expect(settings?.url).toMatch(/^https?:\/\//);
    expect(settings?.defaultUrl).toMatch(/^https?:\/\//);
});

test("persists the automatic update preference and keeps development builds offline", async () => {
    await page.goto("app://bundle/settings");
    const card = page.getByTestId("desktop-updates");
    await expect(card.getByRole("heading", { name: "应用更新" })).toBeVisible();
    const automatic = card.getByLabel("自动检查更新");
    await expect(automatic).toBeChecked();
    await automatic.uncheck();
    await expect
        .poll(async () =>
            readFile(join(userDataDirectory, "app-update-preferences.json"), "utf8").then(
                (raw) => JSON.parse(raw).autoCheck,
                () => undefined
            )
        )
        .toBe(false);
    await page.reload();
    await expect(automatic).not.toBeChecked();
    if (process.env.LATESTNEWS_ELECTRON_PACKAGED_TEST !== "1") {
        await expect(card.getByRole("button", { name: "检查更新", exact: true })).toBeDisabled();
    }
});

test("shows desktop updates on every route and exposes the download action", async () => {
    await electronApp.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0].webContents.send("desktop:updates:changed", {
            currentVersion: "0.7.2",
            autoCheck: true,
            status: "available",
            availableVersion: "0.7.4",
        });
    });
    const notice = page.getByTestId("desktop-update-notice");
    await expect(notice).toContainText("发现新版本 0.7.4");
    await expect(notice.getByRole("button", { name: "下载更新" })).toBeVisible();
    await notice.getByRole("link", { name: "更新设置" }).click();
    await expect(page.getByTestId("desktop-updates")).toBeVisible();
});

test("keeps desktop account tools reachable without a Web installation entry", async () => {
    await page.goto("app://bundle/settings");
    const sidebar = page.getByRole("complementary", { name: "主要导航" });
    await expect(sidebar.getByRole("link", { name: "设置", exact: true })).toBeVisible();
    await expect(page.getByTestId("desktop-updates")).toBeVisible();
    await expect(sidebar.getByRole("button", { name: "安装与下载", exact: true })).toHaveCount(0);
    await expect(sidebar.getByRole("button", { name: /切换到.*主题/ })).toBeVisible();
    const account = sidebar.getByRole("button", {
        name: /(?:正在检查登录状态|账户不可用|登录状态暂不可用|使用 GitHub 登录|打开用户菜单：)/,
    });
    await expect(account).toBeVisible();
    await account.click();
    const accountMenu = sidebar.locator("#account-dropdown");
    await expect(accountMenu).toBeVisible();
    await expect(accountMenu.getByRole("button", { name: "安装与下载", exact: true })).toHaveCount(0);
});

test("hides the Web installation entry in a narrow desktop account menu", async () => {
    const cdpSession = await page.context().newCDPSession(page);

    try {
        await cdpSession.send("Emulation.setDeviceMetricsOverride", {
            width: 700,
            height: 900,
            deviceScaleFactor: 1,
            mobile: false,
        });
        await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(700);
        await page.goto("app://bundle/settings");

        const sidebar = page.getByRole("complementary", { name: "主要导航" });
        await expect(sidebar.getByRole("button", { name: "安装与下载", exact: true })).toHaveCount(0);
        const account = sidebar.getByRole("button", {
            name: /(?:正在检查登录状态|账户不可用|登录状态暂不可用|使用 GitHub 登录|打开用户菜单：)/,
        });
        await account.click();

        const accountMenu = sidebar.locator("#account-dropdown");
        await expect(accountMenu).toBeVisible();
        await expect(accountMenu.getByRole("button", { name: "安装与下载", exact: true })).toHaveCount(0);
        await expect(accountMenu.getByRole("link", { name: "设置", exact: true })).toBeVisible();
        await expect(accountMenu.getByRole("button", { name: /切换到.*主题/ })).toBeVisible();
    } finally {
        await cdpSession.send("Emulation.clearDeviceMetricsOverride");
        await cdpSession.detach();
    }
});

test("saves and resets the desktop API URL through the settings panel", async () => {
    await page.goto("app://bundle/settings");

    const input = page.getByLabel("数据源 API URL");
    const defaultUrl = (await page.evaluate(() => window.latestNewsDesktop?.getNewsApiUrl?.()))?.defaultUrl;
    expect(defaultUrl).toMatch(/^https?:\/\//);
    await input.fill("https://news.example.test");
    await page.getByRole("button", { name: "保存并刷新" }).click();

    await expect
        .poll(async () => (await page.evaluate(() => window.latestNewsDesktop?.getNewsApiUrl?.()))?.url)
        .toBe("https://news.example.test");
    await expect(input).toHaveValue("https://news.example.test");

    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "恢复默认" }).click();

    await expect
        .poll(async () => (await page.evaluate(() => window.latestNewsDesktop?.getNewsApiUrl?.()))?.url)
        .toBe(defaultUrl);
});

test("switches remote and local modes and restores auto mode", async () => {
    await page.goto("app://bundle/settings");

    const mode = page.getByLabel("采集模式");
    const defaultUrl = (await page.evaluate(() => window.latestNewsDesktop?.getNewsApiUrl?.()))?.defaultUrl;
    expect(defaultUrl).toMatch(/^https?:\/\//);
    await mode.selectOption("remote");
    await page.getByRole("button", { name: "保存并刷新" }).click();
    await expect
        .poll(async () => (await page.evaluate(() => window.latestNewsDesktop?.getNewsApiUrl?.()))?.mode)
        .toBe("remote");
    await expect
        .poll(async () => JSON.parse(await readFile(join(userDataDirectory, "news-api-config.json"), "utf8")))
        .toMatchObject({ url: defaultUrl, mode: "remote" });

    await mode.selectOption("local");
    await page.getByRole("button", { name: "保存并刷新" }).click();
    await expect
        .poll(async () => (await page.evaluate(() => window.latestNewsDesktop?.getNewsApiUrl?.()))?.mode)
        .toBe("local");
    await expect
        .poll(async () => JSON.parse(await readFile(join(userDataDirectory, "news-api-config.json"), "utf8")))
        .toMatchObject({ url: defaultUrl, mode: "local" });

    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "恢复默认" }).click();
    await expect
        .poll(async () => (await page.evaluate(() => window.latestNewsDesktop?.getNewsApiUrl?.()))?.mode)
        .toBe("auto");

    await page.getByLabel("数据源 API URL").fill("");
    await mode.selectOption("remote");
    await page.getByRole("button", { name: "保存并刷新" }).click();
    await expect(page.getByText("远端模式需要配置数据源 API 地址。", { exact: true })).toBeVisible();
    await expect
        .poll(async () => (await page.evaluate(() => window.latestNewsDesktop?.getNewsApiUrl?.()))?.mode)
        .toBe("auto");
    await expect
        .poll(async () => (await page.evaluate(() => window.latestNewsDesktop?.getNewsApiUrl?.()))?.url)
        .toBe(defaultUrl);
});

test("saves an empty desktop API URL as local-only mode", async () => {
    await page.goto("app://bundle/settings");

    const input = page.getByLabel("数据源 API URL");
    await input.fill("");
    await page.getByLabel("采集模式").selectOption("local");
    await page.getByRole("button", { name: "保存并刷新" }).click();

    await expect
        .poll(async () => (await page.evaluate(() => window.latestNewsDesktop?.getNewsApiUrl?.()))?.url)
        .toBe("");
    await expect
        .poll(async () => (await page.evaluate(() => window.latestNewsDesktop?.getNewsApiUrl?.()))?.mode)
        .toBe("local");
    await expect(input).toHaveValue("");

    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "恢复默认" }).click();

    await expect
        .poll(async () => (await page.evaluate(() => window.latestNewsDesktop?.getNewsApiUrl?.()))?.url)
        .toMatch(/^https?:\/\//);
});

// Playwright retains the crashed page handle, so run this after the renderer UI tests.
test("recovers one renderer crash and prompts after a second crash", async () => {
    await page.goto("app://bundle/settings");
    await expect(page.getByRole("heading", { name: "设置", level: 1 })).toBeVisible();
    const initial = await electronApp.evaluate(({ BrowserWindow, dialog }) => {
        const window = BrowserWindow.getAllWindows()[0];
        const originalDialog = dialog.showMessageBox;
        const state = {
            crashes: 0,
            prompts: 0,
            retry: () => {},
            restore: () => {
                dialog.showMessageBox = originalDialog;
            },
        };
        const appGlobal = globalThis as typeof globalThis & { recoveryTest?: typeof state };
        appGlobal.recoveryTest = state;
        window.webContents.on("render-process-gone", () => state.crashes++);
        dialog.showMessageBox = () =>
            new Promise((resolve) => {
                state.prompts++;
                state.retry = () => resolve({ response: 0, checkboxChecked: false });
            });
        setTimeout(() => window.webContents.forcefullyCrashRenderer(), 50);
        return window.id;
    });
    const getRecovery = () =>
        electronApp.evaluate(({ BrowserWindow }) => {
            const window = BrowserWindow.getAllWindows()[0];
            const { recoveryTest } = globalThis as typeof globalThis & {
                recoveryTest?: { crashes: number; prompts: number };
            };
            return {
                id: window.id,
                crashed: window.webContents.isCrashed(),
                url: window.webContents.getURL(),
                visible: window.isVisible(),
                crashes: recoveryTest?.crashes,
                prompts: recoveryTest?.prompts,
            };
        });
    await expect.poll(getRecovery).toMatchObject({
        id: initial,
        crashed: false,
        url: "app://bundle/insights",
        visible: true,
        crashes: 1,
        prompts: 0,
    });

    await electronApp.evaluate(({ BrowserWindow }) => {
        setTimeout(() => BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer(), 50);
    });
    await expect.poll(getRecovery).toMatchObject({ id: initial, crashed: true, crashes: 2, prompts: 1 });

    await electronApp.evaluate(() => {
        const { recoveryTest } = globalThis as typeof globalThis & {
            recoveryTest?: { retry: () => void; restore: () => void };
        };
        recoveryTest?.restore();
        recoveryTest?.retry();
    });
    await expect.poll(getRecovery).toMatchObject({ id: initial, crashed: false, crashes: 2, prompts: 1 });
});
