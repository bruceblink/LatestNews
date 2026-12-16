import type { SourceID } from "@shared/types";
import type { ReadingStateKind } from "@shared/reading-state";

import clsx from "clsx";
import { useTitle } from "react-use";
import { useMemo, useState } from "react";
import { getDateLabel } from "~/utils/date";
import { useToast } from "~/hooks/useToast";
import { APP_TITLE } from "~/utils/app-title";
import { usePWAStatus } from "~/hooks/usePWA";
import dataSources from "@shared/data-sources";
import { useHistory } from "~/hooks/useHistory";
import { NewsLink } from "~/components/reading/NewsLink";
import { useRelativeTime } from "~/hooks/useRelativeTime";
import { useReadingState } from "~/hooks/useReadingState";
import { getReadingStateList } from "@shared/reading-state";
import { Link, createFileRoute } from "@tanstack/react-router";
import { normalizeReadingStateUrl } from "@shared/reading-state";
import { formatReadingHistoryExport } from "@shared/history-export";
import { shouldUseOfflineReadingSnapshot } from "@shared/offline-reading-state";
import { hasBrowserStorageValue } from "~/services/offline-reading-state.service";
import { useOfflineReadingSnapshotStatus } from "~/hooks/useOfflineReadingSnapshot";
import { filterReadingHistory, hasReadingHistoryFilters } from "@shared/history-filter";
import {
    getSyncHubConfig,
    saveSyncHubConfig,
    clearSyncHubConfig,
    isSyncHubConfigured,
    defaultSyncHubEndpoint,
    verifySyncHubConnection,
} from "~/services/synchub.service";

export const Route = createFileRoute("/history")({
    component: HistoryPage,
});

function HistoryItem({
    title,
    url,
    sourceName,
    readAt,
    onRemove,
}: {
    title: string;
    url: string;
    sourceName: string;
    readAt: number;
    onRemove: () => void;
}) {
    const relativeTime = useRelativeTime(readAt);

    return (
        <div className="history-item group">
            <div className="min-w-0 flex-1">
                <NewsLink
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="line-clamp-2 text-sm font-medium leading-snug text-zinc-800 dark:text-zinc-200 hover:text-zinc-900 dark:hover:text-cyan-300 transition-colors visited:text-zinc-600 dark:visited:text-zinc-500"
                >
                    {title}
                </NewsLink>
                <div className="mt-1.5 flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-500">
                    <span className="rounded-full bg-zinc-100 dark:bg-zinc-700/40 border border-zinc-200/90 dark:border-zinc-700/40 px-2 py-0.5 text-zinc-700 dark:text-zinc-400">
                        {sourceName}
                    </span>
                    <span>{relativeTime ?? "时间未知"}</span>
                </div>
            </div>
            <button
                type="button"
                title="移除此条记录"
                aria-label={`移除阅读记录：${title}`}
                className="history-remove-button"
                onClick={onRemove}
            >
                <span className="i-ph:x-duotone" aria-hidden="true" />
            </button>
        </div>
    );
}

function HistoryPage() {
    useTitle(`${APP_TITLE} | 阅读历史`);
    const { history, clearHistory, clearSourceHistory, removeHistory, replaceHistory } = useHistory();
    const { readingState, removeState, replaceReadingState } = useReadingState();
    const { isOffline } = usePWAStatus();
    const offlineSnapshot = useOfflineReadingSnapshotStatus();
    const toaster = useToast();
    const [keyword, setKeyword] = useState("");
    const [sourceFilter, setSourceFilter] = useState<SourceID | "">("");
    const [stateTab, setStateTab] = useState<HistoryTab>("history");
    const [syncHubEndpoint, setSyncHubEndpoint] = useState(() => getSyncHubConfig().endpoint);
    const [syncHubApiKey, setSyncHubApiKey] = useState(() => getSyncHubConfig().apiKey);
    const [syncHubChecking, setSyncHubChecking] = useState(false);

    const useHistorySnapshot = shouldUseOfflineReadingSnapshot({
        isOffline,
        hasPersistedLiveValue: hasBrowserStorageValue("reading-history"),
        snapshotState: offlineSnapshot.state,
    });
    const useFavoritesSnapshot = shouldUseOfflineReadingSnapshot({
        isOffline,
        hasPersistedLiveValue: hasBrowserStorageValue("reading-state"),
        snapshotState: offlineSnapshot.state,
    });
    const activeHistory = useHistorySnapshot ? (offlineSnapshot.snapshot?.history ?? history) : history;
    const activeReadingState = useMemo(
        () =>
            useFavoritesSnapshot && offlineSnapshot.snapshot
                ? { ...readingState, favorites: offlineSnapshot.snapshot.favorites }
                : readingState,
        [offlineSnapshot.snapshot, readingState, useFavoritesSnapshot]
    );

    const sourceOptions = useMemo(() => {
        const map = new Map<string, { count: number; name: string }>();
        for (const item of activeHistory) {
            const current = map.get(item.sourceId) ?? {
                count: 0,
                name: dataSources[item.sourceId]?.name ?? item.sourceName,
            };
            current.count += 1;
            map.set(item.sourceId, current);
        }
        return Array.from(map.entries())
            .map(([id, item]) => ({ id, ...item }))
            .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    }, [activeHistory]);
    const effectiveSourceFilter = sourceOptions.some((source) => source.id === sourceFilter) ? sourceFilter : "";

    const hasActiveFilters = hasReadingHistoryFilters({ keyword, sourceId: effectiveSourceFilter });

    const filtered = useMemo(
        () => filterReadingHistory(activeHistory, { keyword, sourceId: effectiveSourceFilter }),
        [activeHistory, keyword, effectiveSourceFilter]
    );

    const groups = useMemo(() => {
        const map = new Map<string, typeof filtered>();
        for (const item of filtered) {
            const label = getDateLabel(item.readAt);
            const group = map.get(label) ?? [];
            map.set(label, group);
            group.push(item);
        }
        return Array.from(map.entries());
    }, [filtered]);

    const handleClearAll = () => {
        if (activeHistory.length === 0) return;
        if (!window.confirm(`确认清空全部 ${activeHistory.length} 条阅读历史？`)) return;
        if (useHistorySnapshot) {
            replaceHistory([]);
            return;
        }
        clearHistory();
    };

    const selectedSource = sourceOptions.find((source) => source.id === effectiveSourceFilter);

    const handleClearSource = () => {
        if (!effectiveSourceFilter || !selectedSource) return;
        if (!window.confirm(`确认清空「${selectedSource.name}」的 ${selectedSource.count} 条阅读历史？`)) return;
        if (useHistorySnapshot) {
            replaceHistory(activeHistory.filter((item) => item.sourceId !== effectiveSourceFilter));
        } else {
            clearSourceHistory(effectiveSourceFilter);
        }
        setSourceFilter("");
    };

    const resetFilters = () => {
        setKeyword("");
        setSourceFilter("");
    };

    const copyFilteredHistory = async () => {
        if (filtered.length === 0) return;

        try {
            await navigator.clipboard.writeText(formatReadingHistoryExport(filtered));
            toaster(`已复制 ${filtered.length} 条阅读历史`, { type: "success" });
        } catch {
            toaster("复制失败，请检查浏览器剪贴板权限", { type: "error" });
        }
    };

    const stateKind = getHistoryTabReadingKind(stateTab);
    const stateItems = stateKind ? getReadingStateList(activeReadingState, stateKind) : [];
    const emptyState = getEmptyState(stateTab, activeHistory.length);

    return (
        <section className="page-stack history-page">
            <div className="surface-panel history-page-header flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                    <h1 className="m-0 text-2xl font-bold text-zinc-800 dark:text-zinc-100">阅读历史</h1>
                    <p className="m-0 mt-2 text-sm text-zinc-600 dark:text-zinc-500">
                        记录最近点击阅读的文章，最多保留 200 条，数据存储在本地浏览器中。
                    </p>
                </div>
                <div className="history-heading-actions flex flex-wrap items-center gap-3 text-sm">
                    <Link to="/archive" search={{}} className="text-cyan-700 dark:text-cyan-300">
                        检索新闻档案
                    </Link>
                    <span className="rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/90 dark:border-zinc-700/50 px-3 py-1 text-zinc-700 dark:text-zinc-300">
                        共 {activeHistory.length} 条
                    </span>
                    <button
                        type="button"
                        className={clsx(
                            "flex items-center gap-2 rounded-full px-3 py-1.5 transition-all",
                            "bg-red-500/8 text-red-700 hover:bg-red-500/14 dark:text-red-300",
                            activeHistory.length === 0 && "opacity-40"
                        )}
                        disabled={activeHistory.length === 0}
                        onClick={handleClearAll}
                    >
                        <span className="i-ph:trash-duotone" aria-hidden="true" />
                        <span>清空历史</span>
                    </button>
                </div>
            </div>

            {isOffline && (useHistorySnapshot || useFavoritesSnapshot) && offlineSnapshot.snapshot && (
                <OfflineReadingSnapshotNotice
                    savedAt={offlineSnapshot.snapshot.savedAt}
                    state={offlineSnapshot.state}
                />
            )}

            <section className="history-sync-panel surface-panel">
                <div className="history-sync-heading">
                    <span className="i-ph:cloud-arrow-up-duotone" aria-hidden="true" />
                    <div>
                        <h2>SyncHub 云端同步</h2>
                        <p>连接服务后，可在设备间同步阅读状态。</p>
                    </div>
                </div>
                <div className="history-sync-fields">
                    <label className="history-sync-field">
                        <span>服务地址</span>
                        <input
                            value={syncHubEndpoint}
                            onChange={(event) => setSyncHubEndpoint(event.target.value)}
                            placeholder={defaultSyncHubEndpoint}
                            className="min-w-0 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-cyan-500 dark:border-zinc-700 dark:bg-zinc-800"
                        />
                    </label>
                    <label className="history-sync-field">
                        <span>LatestNews API Key</span>
                        <input
                            type="password"
                            value={syncHubApiKey}
                            onChange={(event) => setSyncHubApiKey(event.target.value)}
                            placeholder={
                                import.meta.env.LATESTNEWS_DESKTOP && isSyncHubConfigured()
                                    ? "密钥已安全保存；地址不变时可留空"
                                    : "shk_..."
                            }
                            className="min-w-0 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-cyan-500 dark:border-zinc-700 dark:bg-zinc-800"
                        />
                    </label>
                </div>
                <div className="history-sync-actions">
                    <button
                        type="button"
                        disabled={syncHubChecking}
                        onClick={() =>
                            void (async () => {
                                setSyncHubChecking(true);
                                try {
                                    const result = await verifySyncHubConnection(syncHubEndpoint, syncHubApiKey);
                                    toaster(result.message, { type: result.ok ? "success" : "error" });
                                    if (!result.ok) return;
                                    await saveSyncHubConfig({ endpoint: syncHubEndpoint, apiKey: syncHubApiKey });
                                    window.location.reload();
                                } catch (error) {
                                    toaster(error instanceof Error ? error.message : "无法保存 SyncHub 配置", {
                                        type: "error",
                                    });
                                } finally {
                                    setSyncHubChecking(false);
                                }
                            })()
                        }
                        className="rounded-xl bg-cyan-500 px-3 py-2 text-sm font-medium text-zinc-900 disabled:cursor-wait disabled:opacity-60"
                    >
                        {syncHubChecking ? "正在验证" : "验证并保存"}
                    </button>
                    {(syncHubEndpoint !== defaultSyncHubEndpoint || syncHubApiKey || isSyncHubConfigured()) && (
                        <button
                            type="button"
                            onClick={() =>
                                void clearSyncHubConfig()
                                    .then(() => {
                                        setSyncHubEndpoint(defaultSyncHubEndpoint);
                                        setSyncHubApiKey("");
                                        window.location.reload();
                                    })
                                    .catch((error: unknown) => {
                                        toaster(error instanceof Error ? error.message : "无法移除 SyncHub 配置", {
                                            type: "error",
                                        });
                                    })
                            }
                            className="rounded-xl border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-700"
                        >
                            移除
                        </button>
                    )}
                </div>
            </section>

            <div className="history-tabs" role="group" aria-label="阅读状态">
                <TabButton
                    active={stateTab === "history"}
                    label={`已读 ${activeHistory.length}`}
                    onClick={() => setStateTab("history")}
                />
                <TabButton
                    active={stateTab === "later"}
                    label={`稍后读 ${activeReadingState.later.length}`}
                    onClick={() => setStateTab("later")}
                />
                <TabButton
                    active={stateTab === "favorites"}
                    label={`收藏 ${activeReadingState.favorites.length}`}
                    onClick={() => setStateTab("favorites")}
                />
                <TabButton
                    active={stateTab === "hidden"}
                    label={`隐藏 ${activeReadingState.hidden.length}`}
                    onClick={() => setStateTab("hidden")}
                />
            </div>

            {stateTab === "history" && activeHistory.length > 0 && (
                <div className="history-filters surface-panel flex flex-col gap-3 md:flex-row md:items-center">
                    <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-zinc-50/80 dark:bg-zinc-950/30 border border-zinc-200/80 dark:border-zinc-700/35 px-3 py-2">
                        <span className="i-ph:magnifying-glass-duotone text-lg op-50" />
                        <input
                            aria-label="搜索阅读历史"
                            value={keyword}
                            onChange={(e) => setKeyword(e.target.value)}
                            placeholder="搜索标题或来源名称"
                            className="w-full bg-transparent text-sm text-zinc-700 dark:text-zinc-300 outline-none placeholder:text-zinc-500 dark:placeholder:text-zinc-600"
                        />
                        {keyword && (
                            <button
                                type="button"
                                title="清除搜索"
                                className="i-ph:x-circle-duotone op-50 hover:op-80 transition-opacity"
                                onClick={() => setKeyword("")}
                            />
                        )}
                    </label>
                    <select
                        aria-label="按来源筛选阅读历史"
                        value={effectiveSourceFilter}
                        className="rounded-xl bg-zinc-50/80 dark:bg-zinc-950/30 border border-zinc-200/80 dark:border-zinc-700/35 px-3 py-2 text-sm text-zinc-700 dark:text-zinc-300 outline-none"
                        onChange={(e) => setSourceFilter(e.target.value as SourceID | "")}
                    >
                        <option value="">全部来源</option>
                        {sourceOptions.map((source) => (
                            <option value={source.id} key={source.id}>
                                {source.name} ({source.count})
                            </option>
                        ))}
                    </select>
                    {hasActiveFilters && (
                        <button
                            type="button"
                            className="flex items-center justify-center gap-2 rounded-xl bg-zinc-100 px-3 py-2 text-sm text-zinc-700 transition-all hover:bg-zinc-200 dark:bg-zinc-800/60 dark:text-zinc-300 dark:hover:bg-zinc-700/70"
                            onClick={resetFilters}
                        >
                            <span className="i-ph:arrow-counter-clockwise-duotone" />
                            <span>重置筛选</span>
                        </button>
                    )}
                    {effectiveSourceFilter && (
                        <button
                            type="button"
                            className="flex items-center justify-center gap-2 rounded-xl bg-red-500/8 px-3 py-2 text-sm text-red-700 transition-all hover:bg-red-500/14 dark:text-red-300"
                            onClick={handleClearSource}
                        >
                            <span className="i-ph:trash-duotone" />
                            <span>清空来源</span>
                        </button>
                    )}
                    <button
                        type="button"
                        className="flex items-center justify-center gap-2 rounded-xl bg-cyan-500/12 px-3 py-2 text-sm text-cyan-800 transition-all hover:bg-cyan-500/20 dark:text-cyan-300 disabled:cursor-not-allowed disabled:op-40"
                        disabled={filtered.length === 0}
                        onClick={() => void copyFilteredHistory()}
                    >
                        <span className="i-ph:copy-duotone" />
                        <span>复制结果</span>
                    </button>
                </div>
            )}

            {stateTab === "history" && filtered.length > 0 ? (
                <div className="flex flex-col gap-5">
                    {groups.map(([label, items]) => (
                        <div key={label}>
                            <div className="mb-2 px-1 text-xs font-semibold text-zinc-600 dark:text-zinc-500 tracking-wide">
                                {label}
                            </div>
                            <div className="flex flex-col gap-2">
                                {items.map((item) => (
                                    <HistoryItem
                                        key={`${item.url}-${item.readAt}`}
                                        title={item.title}
                                        url={item.url}
                                        sourceName={item.sourceName}
                                        readAt={item.readAt}
                                        onRemove={() => {
                                            if (useHistorySnapshot) {
                                                replaceHistory(
                                                    activeHistory.filter(
                                                        (historyItem) =>
                                                            normalizeReadingStateUrl(historyItem.url) !==
                                                            normalizeReadingStateUrl(item.url)
                                                    )
                                                );
                                                return;
                                            }
                                            removeHistory(item.url);
                                        }}
                                    />
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            ) : stateTab !== "history" && stateItems.length > 0 ? (
                <div className="flex flex-col gap-2">
                    {stateItems.map((item) => (
                        <SavedReadingItem
                            key={`${item.url}-${item.updatedAt}`}
                            title={item.title}
                            url={item.url}
                            sourceName={item.sourceName}
                            updatedAt={item.updatedAt}
                            removeTitle={stateTab === "hidden" ? "取消隐藏" : "移除此条记录"}
                            onRemove={() => {
                                if (!stateKind) return;
                                if (useFavoritesSnapshot && stateKind === "favorite") {
                                    replaceReadingState({
                                        ...readingState,
                                        favorites: activeReadingState.favorites.filter(
                                            (favorite) => favorite.url !== item.url
                                        ),
                                    });
                                    return;
                                }
                                removeState(stateKind, item.url);
                            }}
                        />
                    ))}
                </div>
            ) : (
                <div className="history-empty-state" role="status">
                    <span className={emptyState.icon} aria-hidden="true" />
                    <h2>{emptyState.title}</h2>
                    <p>{emptyState.description}</p>
                    {stateTab === "history" && activeHistory.length === 0 && (
                        <Link to="/c/$column" params={{ column: "hottest" }} className="history-empty-action">
                            浏览热门资讯
                            <span className="i-ph:arrow-right-duotone" aria-hidden="true" />
                        </Link>
                    )}
                    {stateTab === "history" && activeHistory.length > 0 && hasActiveFilters && (
                        <button type="button" className="history-empty-action" onClick={resetFilters}>
                            重置筛选
                        </button>
                    )}
                </div>
            )}
        </section>
    );
}

function OfflineReadingSnapshotNotice({
    savedAt,
    state,
}: {
    savedAt: number;
    state: "fresh" | "stale" | "invalid" | "missing";
}) {
    const isStale = state === "stale";

    return (
        <section className="flex items-start gap-3 rounded-xl border border-amber-500/25 bg-amber-500/8 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
            <span className="mt-0.5 i-ph:archive-duotone text-lg" />
            <div>
                <div className="font-semibold">正在使用离线阅读快照</div>
                <div className="mt-1 text-xs op-80">
                    保存于 {new Date(savedAt).toLocaleString("zh-CN")}
                    {isStale ? "，内容可能不是最新版本。" : "，恢复网络后会继续使用当前本地数据。"}
                </div>
            </div>
        </section>
    );
}

function TabButton({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
    return (
        <button
            type="button"
            className={clsx(
                "history-tab-button rounded-xl px-3 py-2 text-sm transition-all",
                active
                    ? "bg-cyan-500/16 text-cyan-800 dark:text-cyan-300"
                    : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-500 dark:hover:bg-zinc-800/70"
            )}
            aria-pressed={active}
            onClick={onClick}
        >
            {label}
        </button>
    );
}

type HistoryTab = "history" | "later" | "favorites" | "hidden";

function SavedReadingItem({
    title,
    url,
    sourceName,
    updatedAt,
    removeTitle = "移除此条记录",
    onRemove,
}: {
    title: string;
    url: string;
    sourceName: string;
    updatedAt: number;
    removeTitle?: string;
    onRemove: () => void;
}) {
    const relativeTime = useRelativeTime(updatedAt);

    return (
        <div className="history-item group">
            <div className="min-w-0 flex-1">
                <NewsLink
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="line-clamp-2 text-sm font-medium leading-snug text-zinc-800 dark:text-zinc-200 hover:text-zinc-900 dark:hover:text-cyan-300 transition-colors visited:text-zinc-600 dark:visited:text-zinc-500"
                >
                    {title}
                </NewsLink>
                <div className="mt-1.5 flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-500">
                    <span className="rounded-full bg-zinc-100 dark:bg-zinc-700/40 border border-zinc-200/90 dark:border-zinc-700/40 px-2 py-0.5 text-zinc-700 dark:text-zinc-400">
                        {sourceName}
                    </span>
                    <span>{relativeTime ?? "时间未知"}</span>
                </div>
            </div>
            <button
                type="button"
                title={removeTitle}
                aria-label={`${removeTitle}：${title}`}
                className="history-remove-button"
                onClick={onRemove}
            >
                <span className="i-ph:x-duotone" aria-hidden="true" />
            </button>
        </div>
    );
}

function getHistoryTabReadingKind(tab: HistoryTab): ReadingStateKind | undefined {
    if (tab === "later") return "later";
    if (tab === "favorites") return "favorite";
    if (tab === "hidden") return "hidden";
    return undefined;
}

function getEmptyState(tab: HistoryTab, historyLength: number) {
    if (tab === "later") {
        return {
            icon: "i-ph:bookmark-simple-duotone",
            title: "还没有稍后读内容",
            description: "在新闻卡片上选择“稍后读”，文章就会保存在这里。",
        };
    }
    if (tab === "favorites") {
        return {
            icon: "i-ph:star-duotone",
            title: "还没有收藏内容",
            description: "收藏的文章会集中显示在这里，方便以后再次阅读。",
        };
    }
    if (tab === "hidden") {
        return {
            icon: "i-ph:eye-slash-duotone",
            title: "没有隐藏内容",
            description: "隐藏的文章会保存在这里，你可以随时恢复显示。",
        };
    }
    if (historyLength === 0) {
        return {
            icon: "i-ph:clock-counter-clockwise-duotone",
            title: "还没有阅读记录",
            description: "打开任意新闻后，LatestNews 会自动记录阅读时间。",
        };
    }
    return {
        icon: "i-ph:magnifying-glass-duotone",
        title: "没有匹配的记录",
        description: "调整搜索词或来源筛选，再查看阅读历史。",
    };
}
