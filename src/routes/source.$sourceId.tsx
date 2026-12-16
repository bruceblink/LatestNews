import type { SourceID, SourceResponse } from "@shared/types";
import type { SourceMetadataItem } from "@shared/source-metadata";
import type { SourceHealthEvent, SourceHealthSnapshot } from "@shared/source-health-types";

import clsx from "clsx";
import { useAtomValue } from "jotai";
import { useTitle } from "react-use";
import { useMemo, useState } from "react";
import { APP_TITLE } from "~/utils/app-title";
import { useFocusWith } from "~/hooks/useFocus";
import { useHistory } from "~/hooks/useHistory";
import { useQueryClient } from "@tanstack/react-query";
import { NewsLink } from "~/components/reading/NewsLink";
import { useRelativeTime } from "~/hooks/useRelativeTime";
import { useReadingState } from "~/hooks/useReadingState";
import { createUnifiedFeedView } from "@shared/unified-feed";
import { isDynamicSourceId } from "@shared/dynamic-source-id";
import { Link, createFileRoute } from "@tanstack/react-router";
import { normalizeReadingStateUrl } from "@shared/reading-state";
import { useSourceHealthSummary } from "~/hooks/useSourceHealth";
import { getSourceAdapterKindLabel } from "@shared/source-adapter";
import { useReloadCachedQuery } from "~/hooks/useReloadCachedQuery";
import { ReadingStateActions } from "~/components/reading/ReadingStateActions";
import { runtimeCatalogRevisionAtom } from "~/services/runtime-source-catalog.service";
import {
    fetchUnifiedFeed,
    fetchSourceItemsV1,
    fetchSourceMetadata,
    fetchSourceMetadataItem,
} from "~/services/source.service";
import {
    getSourceCacheKey,
    sourceMetadataCacheKey,
    getUnifiedFeedCacheKey,
    getSourceItemsV1CacheKey,
    getSourceMetadataItemCacheKey,
} from "@shared/source-api";

export const Route = createFileRoute("/source/$sourceId")({
    component: SourceDetailPage,
});

function SourceDetailPage() {
    const { sourceId } = Route.useParams();
    const requestedId = sourceId as SourceID;
    const catalogRevision = useAtomValue(runtimeCatalogRevisionAtom);
    const queryClient = useQueryClient();
    const { history, addHistory } = useHistory();
    const { hiddenUrls, isHiddenUrl } = useReadingState();
    const [isClearingCache, setIsClearingCache] = useState(false);
    const [clearCacheError, setClearCacheError] = useState<string>();
    const [refreshMessage, setRefreshMessage] = useState<string>();

    const metadataItemQuery = useReloadCachedQuery({
        kind: "metadata-item",
        // Dynamic identity changes with the live catalog revision.
        persist: !isDynamicSourceId(requestedId),
        queryKey: [...getSourceMetadataItemCacheKey(requestedId), isDynamicSourceId(requestedId) ? catalogRevision : 0],
        queryFn: () => fetchSourceMetadataItem(requestedId),
        staleTime: 1000 * 60 * 10,
        retry: false,
    });
    const metadataItem = metadataItemQuery.data?.data;
    const id = metadataItemQuery.data?.meta.canonicalSourceId ?? requestedId;
    const { sourceHealthMap } = useSourceHealthSummary();
    const { isFocused, toggleFocus } = useFocusWith(id);
    const health = sourceHealthMap.get(id);
    const metadataQuery = useReloadCachedQuery({
        kind: "metadata",
        queryKey: sourceMetadataCacheKey,
        queryFn: fetchSourceMetadata,
        enabled: Boolean(metadataItem?.column),
        staleTime: 1000 * 60 * 10,
        retry: false,
    });

    useTitle(`${APP_TITLE} | ${metadataItem?.name ?? sourceId}`);

    const sourceItemsQueryKey = useMemo(() => getSourceItemsV1CacheKey(id, { limit: 20 }), [id]);
    const itemsQuery = useReloadCachedQuery({
        kind: "source-items",
        queryKey: sourceItemsQueryKey,
        queryFn: async () => {
            const response = await fetchSourceItemsV1(id, { limit: 20 });
            const previous = queryClient.getQueryData<typeof response>(sourceItemsQueryKey);
            if (response.data.status === "empty" && previous?.data.items.length) {
                return {
                    ...previous,
                    data: { ...previous.data, status: "stale-cache" as const },
                    meta: { ...previous.meta, status: "stale-cache" as const },
                };
            }
            return response;
        },
        enabled: Boolean(metadataItem && !metadataItem.disabled),
        staleTime: 1000 * 60 * 2,
        retry: false,
    });

    const relatedFeedPayload = useMemo(
        () => ({
            sources: metadataItem?.column
                ? (metadataQuery.data?.data.columns
                      .find((column) => column.id === metadataItem.column)
                      ?.sourceIds.filter((source) => source !== id)
                      .slice(0, 8) ?? [])
                : [],
        }),
        [id, metadataItem?.column, metadataQuery.data?.data.columns]
    );

    const relatedFeedQuery = useReloadCachedQuery({
        kind: "feed",
        queryKey: getUnifiedFeedCacheKey(relatedFeedPayload),
        queryFn: () => fetchUnifiedFeed(relatedFeedPayload),
        enabled: relatedFeedPayload.sources.length > 0,
        staleTime: 1000 * 60 * 3,
        retry: false,
    });
    const relatedFeed = useMemo(
        () =>
            createUnifiedFeedView(relatedFeedQuery.data?.data ?? [], {
                hiddenUrls,
                limit: 6,
            }),
        [hiddenUrls, relatedFeedQuery.data?.data]
    );
    const readUrls = useMemo(() => new Set(history.map((item) => normalizeReadingStateUrl(item.url))), [history]);
    const detailItems = itemsQuery.data?.data;
    const cardItems = queryClient.getQueryData<SourceResponse>(getSourceCacheKey(id));
    const previousItems = detailItems?.items.length ? detailItems : cardItems;
    const displayedItems = detailItems?.status === "empty" ? previousItems : (detailItems ?? cardItems);
    const isShowingHistory =
        Boolean(displayedItems?.items.length) &&
        (itemsQuery.isError ||
            displayedItems !== detailItems ||
            displayedItems?.status === "stale-cache" ||
            displayedItems?.status === "degraded-cache");
    const visibleItems = useMemo(
        () => displayedItems?.items.filter((item) => !isHiddenUrl(item.url)).slice(0, 20) ?? [],
        [displayedItems?.items, isHiddenUrl]
    );
    const handleClearCacheRefresh = async () => {
        setIsClearingCache(true);
        setClearCacheError(undefined);
        setRefreshMessage(undefined);
        try {
            const response = await fetchSourceItemsV1(id, { limit: 20, latest: true, clearCache: true });
            if (response.data.items.length || !previousItems?.items.length) {
                queryClient.setQueryData(sourceItemsQueryKey, response);
                void itemsQuery.remember(response);
            }
            if (response.data.status === "stale-cache" || response.data.status === "degraded-cache") {
                setRefreshMessage("来源暂未更新，正在显示历史数据。");
            } else if (response.data.status === "empty" && previousItems?.items.length) {
                setRefreshMessage("来源未返回新内容，已保留上次内容。");
            }
        } catch {
            setClearCacheError(previousItems?.items.length ? "当前显示的内容已保留。" : "请稍后重试。");
        } finally {
            setIsClearingCache(false);
        }
    };

    const handleRetryMetadata = () => void metadataItemQuery.refetch();

    if (metadataItemQuery.isPending && !metadataItemQuery.isError) {
        return (
            <section className="mx-auto max-w-5xl px-1 md:px-4">
                <PanelEmpty label="正在加载来源详情" />
            </section>
        );
    }

    if (!metadataItem) {
        if ([400, 404].includes(getErrorStatus(metadataItemQuery.error) ?? 0)) {
            return (
                <section className="page-stack source-page">
                    <div className="surface-panel source-not-found p-8 text-center text-sm">
                        未找到或无效的数据源。
                        <Link
                            to="/feed"
                            search={{ q: undefined, scope: undefined }}
                            className="ml-2 text-cyan-700 dark:text-cyan-300"
                        >
                            返回 Feed
                        </Link>
                    </div>
                </section>
            );
        }

        return (
            <section className="page-stack source-page">
                <div className="surface-panel flex flex-col items-center gap-3 p-8 text-center" role="alert">
                    <div>
                        无法加载来源详情
                        {metadataItemQuery.error instanceof Error ? `：${metadataItemQuery.error.message}` : "。"}
                    </div>
                    <button
                        type="button"
                        className="history-empty-action"
                        disabled={metadataItemQuery.isFetching}
                        onClick={handleRetryMetadata}
                    >
                        <span className="i-ph:arrow-clockwise-duotone" aria-hidden="true" />
                        重试
                    </button>
                </div>
            </section>
        );
    }

    return (
        <section className="page-stack source-page">
            <div className="surface-panel source-detail-hero p-4">
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                    <div className="flex min-w-0 gap-4">
                        {metadataItem.home ? (
                            <a
                                className="h-14 w-14 shrink-0 rounded-2xl bg-cover bg-center ring-1 ring-zinc-300/85 dark:ring-zinc-700/65"
                                aria-label={`打开${metadataItem.name}源站`}
                                href={metadataItem.home}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ backgroundImage: `url(/icons/${metadataItem.id.split("-")[0]}.png)` }}
                            />
                        ) : (
                            <span
                                className="h-14 w-14 shrink-0 rounded-2xl bg-cover bg-center ring-1 ring-zinc-300/85 dark:ring-zinc-700/65"
                                aria-hidden="true"
                                style={{ backgroundImage: `url(/icons/${metadataItem.id.split("-")[0]}.png)` }}
                            />
                        )}
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                                <h1 className="m-0 text-2xl font-bold text-zinc-800 dark:text-zinc-100">
                                    {metadataItem.name}
                                </h1>
                                {metadataItem.title && (
                                    <span
                                        className={clsx(
                                            "rounded px-2 py-1 text-xs",
                                            `color-${metadataItem.color} bg-zinc-100/90 dark:bg-zinc-800/70 op-85`
                                        )}
                                    >
                                        {metadataItem.title}
                                    </span>
                                )}
                                <HealthBadge health={health} />
                                {metadataItem.disabled && <span className="text-xs text-neutral-500">已停用</span>}
                            </div>
                            <div className="mt-1 text-sm text-zinc-600 dark:text-zinc-500">{metadataItem.id}</div>
                            {metadataItem.description && (
                                <p className="m-0 mt-3 max-w-2xl text-sm leading-6 text-zinc-700 dark:text-zinc-400">
                                    {metadataItem.description}
                                </p>
                            )}
                            <div className="mt-3 flex flex-wrap gap-2 text-xs text-zinc-600 dark:text-zinc-500">
                                <InfoPill label={metadataItem.columnName ?? "未分类"} icon="i-ph:folders-duotone" />
                                <InfoPill label={getSourceTypeLabel(metadataItem.type)} icon="i-ph:stack-duotone" />
                                <InfoPill
                                    label={`${Math.round(metadataItem.interval / 1000)} 秒间隔`}
                                    icon="i-ph:clock-duotone"
                                />
                                {itemsQuery.data?.data.status && (
                                    <InfoPill
                                        label={getSourceStatusLabel(itemsQuery.data.data.status)}
                                        icon="i-ph:database-duotone"
                                    />
                                )}
                            </div>
                        </div>
                    </div>
                    <div className="flex flex-wrap gap-2 md:justify-end">
                        <button
                            type="button"
                            className={clsx(
                                "inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm transition-all disabled:cursor-not-allowed disabled:opacity-60",
                                isFocused
                                    ? "bg-cyan-500 text-zinc-900 font-semibold"
                                    : "bg-cyan-500/14 text-cyan-800 hover:bg-cyan-500/24 dark:text-cyan-300"
                            )}
                            aria-pressed={isFocused}
                            onClick={toggleFocus}
                        >
                            <span className={isFocused ? "i-ph:star-fill" : "i-ph:star-duotone"} aria-hidden="true" />
                            <span>{isFocused ? "已关注" : "加入关注"}</span>
                        </button>
                        {metadataItem.home && (
                            <a
                                href={metadataItem.home}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-2 rounded-full bg-zinc-200/75 px-3 py-1.5 text-sm text-zinc-700 transition-all hover:bg-zinc-300/80 dark:bg-zinc-800/65 dark:text-zinc-300 dark:hover:bg-zinc-700/75"
                            >
                                <span className="i-ph:arrow-square-out-duotone" aria-hidden="true" />
                                <span>源站</span>
                            </a>
                        )}
                        <button
                            type="button"
                            className="inline-flex items-center gap-2 rounded-full bg-zinc-200/75 px-3 py-1.5 text-sm text-zinc-700 transition-all hover:bg-zinc-300/80 disabled:cursor-wait disabled:opacity-60 dark:bg-zinc-800/65 dark:text-zinc-300 dark:hover:bg-zinc-700/75"
                            disabled={metadataItem.disabled || itemsQuery.isFetching || isClearingCache}
                            aria-busy={itemsQuery.isFetching}
                            onClick={() => {
                                setClearCacheError(undefined);
                                setRefreshMessage(undefined);
                                void itemsQuery.refetch();
                            }}
                        >
                            <span
                                className={clsx(
                                    "i-ph:arrow-clockwise-duotone",
                                    itemsQuery.isFetching && "motion-safe:animate-spin"
                                )}
                                aria-hidden="true"
                            />
                            <span>{itemsQuery.isFetching ? "刷新中" : "刷新"}</span>
                        </button>
                        <button
                            type="button"
                            className="inline-flex items-center gap-2 rounded-full bg-amber-500/12 px-3 py-1.5 text-sm text-amber-800 transition-all hover:bg-amber-500/18 disabled:cursor-wait disabled:opacity-60 dark:text-amber-300"
                            disabled={metadataItem.disabled || isClearingCache || itemsQuery.isFetching}
                            aria-busy={isClearingCache}
                            onClick={() => void handleClearCacheRefresh()}
                        >
                            <span
                                className={clsx(
                                    isClearingCache
                                        ? "i-ph:spinner-gap-duotone motion-safe:animate-spin"
                                        : "i-ph:arrow-counter-clockwise-duotone"
                                )}
                                aria-hidden="true"
                            />
                            <span>
                                {isClearingCache ? "清理中" : clearCacheError ? "重试清缓存刷新" : "清缓存刷新"}
                            </span>
                        </button>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <MetricCard
                    label="最近条目"
                    value={Math.min(displayedItems?.items.length ?? 0, 20)}
                    icon="i-ph:newspaper-duotone"
                />
                <MetricCard label="健康状态" value={getHealthMetricLabel(health)} icon="i-ph:heartbeat-duotone" />
                <MetricCard label="成功次数" value={health?.successCount ?? 0} icon="i-ph:check-circle-duotone" />
                <MetricCard label="失败次数" value={health?.errorCount ?? 0} icon="i-ph:warning-circle-duotone" />
            </div>

            <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
                <section className="surface-panel p-4">
                    <PanelTitle icon="i-ph:newspaper-duotone" title="最近更新" />
                    <div className="mt-4 flex flex-col gap-2">
                        {clearCacheError && (
                            <div
                                className="rounded-xl bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300"
                                role="alert"
                            >
                                清缓存刷新失败。{clearCacheError}
                            </div>
                        )}
                        {!clearCacheError && (refreshMessage || isShowingHistory) && (
                            <div
                                className="rounded-lg border border-amber-500/25 px-3 py-2 text-sm text-amber-800 dark:text-amber-300"
                                role="status"
                            >
                                {refreshMessage ?? "当前显示历史数据。"}
                            </div>
                        )}
                        {itemsQuery.isError && !displayedItems?.items.length && (
                            <div
                                className="rounded-xl bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300"
                                role="alert"
                            >
                                暂时无法加载最近更新。请点击刷新重试。
                            </div>
                        )}
                        {visibleItems.length ? (
                            visibleItems.map((item) => {
                                const isRead = readUrls.has(normalizeReadingStateUrl(item.url));
                                return (
                                    <article
                                        key={item.id}
                                        className={clsx(
                                            "source-item-article group rounded-xl border px-3 py-3 transition-all",
                                            isRead
                                                ? "border-zinc-200/75 bg-zinc-100/70 dark:border-zinc-800/70 dark:bg-zinc-800/34"
                                                : "border-zinc-200/85 bg-white/84 hover:border-zinc-300/90 hover:bg-zinc-100/95 dark:border-zinc-700/32 dark:bg-zinc-800/54 dark:hover:border-zinc-600/55 dark:hover:bg-zinc-800/78"
                                        )}
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <NewsLink
                                                href={item.url}
                                                preferredHref={item.mobileUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="min-w-0 flex-1"
                                                onClick={() => addHistory(id, item.id, item.title, item.url)}
                                            >
                                                <div className="line-clamp-2 text-sm font-medium leading-5 text-zinc-800 transition-colors group-hover:text-cyan-700 dark:text-zinc-200 dark:group-hover:text-cyan-300">
                                                    {item.title}
                                                    {isRead && <ReadBadge />}
                                                </div>
                                            </NewsLink>
                                            <ReadingStateActions
                                                entry={{
                                                    newsId: item.id,
                                                    title: item.title,
                                                    url: item.url,
                                                    sourceId: id,
                                                    sourceName: metadataItem.name,
                                                }}
                                                className="shrink-0"
                                            />
                                        </div>
                                        {(item.pubDate ?? item.extra?.date) && (
                                            <div className="mt-2 text-xs text-zinc-600 dark:text-zinc-500">
                                                <RelativeTimeLabel time={(item.pubDate ?? item.extra?.date)!} />
                                            </div>
                                        )}
                                    </article>
                                );
                            })
                        ) : (
                            <PanelEmpty
                                label={
                                    itemsQuery.isFetching
                                        ? "正在加载最近更新"
                                        : itemsQuery.isError
                                          ? "暂时无法读取最近更新"
                                          : "暂无最近更新"
                                }
                            />
                        )}
                    </div>
                </section>

                <aside className="flex flex-col gap-4">
                    <HealthPanel health={health} />
                    <section className="surface-panel p-4">
                        <PanelTitle icon="i-ph:compass-duotone" title="同类动态" />
                        <div className="mt-4 flex flex-col gap-2">
                            {relatedFeed.items.length ? (
                                relatedFeed.items.map((item) => (
                                    <Link
                                        key={item.id}
                                        to="/source/$sourceId"
                                        params={{ sourceId: item.sourceId }}
                                        className="rounded-xl bg-white/74 px-3 py-2 text-sm text-zinc-700 transition-all hover:bg-zinc-100/95 dark:bg-zinc-800/50 dark:text-zinc-400 dark:hover:bg-zinc-800/72"
                                    >
                                        <div className="line-clamp-2">{item.title}</div>
                                        <div className="mt-1 text-xs text-zinc-500">{item.sourceName}</div>
                                    </Link>
                                ))
                            ) : (
                                <PanelEmpty label="暂无同类动态" />
                            )}
                        </div>
                    </section>
                </aside>
            </div>
        </section>
    );
}

function HealthPanel({ health }: { health?: SourceHealthSnapshot }) {
    return (
        <section className="surface-panel p-4">
            <PanelTitle icon="i-ph:heartbeat-duotone" title="健康摘要" />
            <div className="mt-4 grid gap-2 text-sm">
                <InfoRow label="状态" value={getHealthMetricLabel(health)} />
                <InfoRow label="执行器" value={getSourceAdapterKindLabel(health?.adapterKind)} />
                <InfoRow label="连续失败" value={health ? String(health.consecutiveFailures) : "-"} />
                <InfoRow label="缓存降级" value={health?.cacheDegraded ? "是" : "否"} />
                <InfoRow label="最近耗时" value={health?.lastDurationMs ? `${health.lastDurationMs} ms` : "-"} />
                <InfoRow
                    label="最近条数"
                    value={health?.lastItemCount !== undefined ? String(health.lastItemCount) : "-"}
                />
                <InfoRow
                    label="最近错误"
                    value={health?.lastErrorAt ? new Date(health.lastErrorAt).toLocaleString("zh-CN") : "-"}
                />
            </div>
            {health?.lastErrorMessage && (
                <div
                    className="mt-3 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300"
                    role="alert"
                >
                    {health.lastErrorMessage}
                </div>
            )}
            <HealthEventList events={health?.recentEvents ?? []} />
        </section>
    );
}

function HealthEventList({ events }: { events: SourceHealthEvent[] }) {
    return (
        <div className="mt-4 border-t border-zinc-200/80 pt-3 dark:border-zinc-700/38">
            <div className="mb-2 text-sm font-medium text-zinc-700 dark:text-zinc-300">最近健康事件</div>
            {events.length ? (
                <div className="flex flex-col gap-2">
                    {events.slice(0, 5).map((event, index) => (
                        <HealthEventItem key={`${event.occurredAt}-${event.status}-${index}`} event={event} />
                    ))}
                </div>
            ) : (
                <div className="rounded-xl bg-white/74 px-3 py-2 text-xs text-zinc-500 dark:bg-zinc-800/50 dark:text-zinc-500">
                    暂无事件记录
                </div>
            )}
        </div>
    );
}

function HealthEventItem({ event }: { event: SourceHealthEvent }) {
    const label = event.status === "healthy" ? "成功" : "失败";
    const occurredAt = new Date(event.occurredAt).toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    });

    return (
        <div className="rounded-xl bg-white/74 px-3 py-2 dark:bg-zinc-800/50">
            <div className="flex items-center justify-between gap-2 text-xs">
                <span
                    className={clsx(
                        "rounded-full px-2 py-0.5 font-medium",
                        event.status === "healthy"
                            ? "bg-green-500/10 text-green-700 dark:text-green-300"
                            : "bg-red-500/10 text-red-700 dark:text-red-300"
                    )}
                >
                    {label}
                </span>
                <span className="text-zinc-500 dark:text-zinc-500">{occurredAt}</span>
            </div>
            <div className="mt-1 text-xs text-zinc-600 dark:text-zinc-500">
                耗时 {event.durationMs} ms
                {event.itemCount !== undefined ? ` · 返回 ${event.itemCount} 条` : ""}
            </div>
            {event.errorMessage && (
                <div className="mt-1 line-clamp-2 text-xs text-red-700 dark:text-red-300">{event.errorMessage}</div>
            )}
        </div>
    );
}

function MetricCard({ label, value, icon }: { label: string; value: number | string; icon: string }) {
    return (
        <div className="surface-panel source-metric-card p-4">
            <div className="flex items-center justify-between text-sm text-zinc-600 dark:text-zinc-500">
                <span>{label}</span>
                <span className={clsx("text-lg text-cyan-600 dark:text-cyan-300", icon)} aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-zinc-800 dark:text-zinc-100">{value}</div>
        </div>
    );
}

function PanelTitle({ icon, title }: { icon: string; title: string }) {
    return (
        <div className="flex items-center gap-2 text-zinc-800 dark:text-zinc-100">
            <span className={clsx("text-lg text-cyan-600 dark:text-cyan-300", icon)} aria-hidden="true" />
            <h2 className="m-0 text-base font-semibold">{title}</h2>
        </div>
    );
}

function InfoPill({ icon, label }: { icon: string; label: string }) {
    return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/80 bg-zinc-100/80 px-2.5 py-1 text-zinc-700 dark:border-zinc-700/45 dark:bg-zinc-800/65 dark:text-zinc-400">
            <span className={icon} aria-hidden="true" />
            <span>{label}</span>
        </span>
    );
}

function InfoRow({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-white/74 px-3 py-2 dark:bg-zinc-800/50">
            <span className="text-zinc-600 dark:text-zinc-500">{label}</span>
            <span className="text-right text-zinc-800 dark:text-zinc-200">{value}</span>
        </div>
    );
}

function HealthBadge({ health }: { health?: SourceHealthSnapshot }) {
    const label = getHealthMetricLabel(health);
    const className =
        health?.status === "failing"
            ? "bg-red-500/10 text-red-700 dark:text-red-300"
            : health?.status === "healthy"
              ? "bg-green-500/10 text-green-700 dark:text-green-300"
              : "bg-zinc-200/75 text-zinc-700 dark:bg-zinc-700/35 dark:text-zinc-500";

    return <span className={clsx("rounded px-2 py-1 text-xs", className)}>{label}</span>;
}

function ReadBadge() {
    return (
        <span className="ml-2 inline-flex items-center gap-0.5 rounded bg-zinc-200/75 px-1.5 py-0.5 text-[10px] leading-none text-zinc-500 dark:bg-zinc-800/70 dark:text-zinc-500">
            <span className="i-ph:check-duotone text-xs" aria-hidden="true" />
            <span>已读</span>
        </span>
    );
}

function RelativeTimeLabel({ time }: { time: number | string }) {
    const relativeTime = useRelativeTime(time);
    return <>{relativeTime ?? "时间未知"}</>;
}

function PanelEmpty({ label }: { label: string }) {
    return (
        <div className="flex min-h-32 flex-1 items-center justify-center rounded-xl bg-zinc-100/70 text-sm text-zinc-500 dark:bg-zinc-800/45 dark:text-zinc-500">
            {label}
        </div>
    );
}

function getSourceTypeLabel(type: SourceMetadataItem["type"]) {
    if (type === "hottest") return "热门榜";
    if (type === "realtime") return "实时流";
    return "普通源";
}

function getSourceStatusLabel(status: string) {
    if (status === "cache") return "缓存";
    if (status === "degraded-cache") return "降级缓存";
    if (status === "stale-cache") return "旧缓存";
    if (status === "empty") return "空数据";
    return "最新";
}

function getHealthMetricLabel(health?: SourceHealthSnapshot) {
    if (!health) return "未采样";
    if (health.status === "healthy") return "正常";
    if (health.status === "failing") return "异常";
    return "未采样";
}

function getErrorStatus(error: unknown) {
    if (!error || typeof error !== "object") return undefined;
    if ("status" in error && typeof error.status === "number") return error.status;
    if ("statusCode" in error && typeof error.statusCode === "number") return error.statusCode;
    return undefined;
}
