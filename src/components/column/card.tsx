import type { SourceHealthStatus } from "@shared/source-health-types";
import type { NewsItem, SourceID, SourceResponse } from "@shared/types";

import clsx from "clsx";
import { useWindowSize } from "react-use";
import { useHistory } from "~/hooks/useHistory";
import dataSources from "@shared/data-sources.ts";
import { useNewsSource } from "~/hooks/useNewsSource";
import { NewsLink } from "~/components/reading/NewsLink";
import { useReadingState } from "~/hooks/useReadingState";
import { useRelativeTime } from "~/hooks/useRelativeTime.ts";
import { CardHeader } from "~/components/column/cardHeader.tsx";
import { normalizeReadingStateUrl } from "@shared/reading-state";
import { motion, useInView, AnimatePresence } from "framer-motion";
import { ReadingStateActions } from "~/components/reading/ReadingStateActions";
import React, { useRef, useMemo, useState, useEffect, forwardRef, useCallback, useImperativeHandle } from "react";

import { OverlayScrollbar } from "../common/overlay-scrollbar";

export interface ItemsProps extends React.HTMLAttributes<HTMLDivElement> {
    id: SourceID;
    healthStatus?: SourceHealthStatus;
    /**
     * 是否显示透明度，拖动时原卡片的样式
     */
    isDragging?: boolean;
    setHandleRef?: (ref: HTMLElement | null) => void;
}

interface NewsCardProps {
    id: SourceID;
    healthStatus?: SourceHealthStatus;
    setHandleRef?: (ref: HTMLElement | null) => void;
}

export const CardWrapper = forwardRef<HTMLElement, ItemsProps>(
    ({ id, healthStatus, isDragging, setHandleRef, style, ...props }, dndRef) => {
        const ref = useRef<HTMLDivElement>(null);

        const inView = useInView(ref, {
            once: true,
        });

        useImperativeHandle(dndRef, () => ref.current! as HTMLDivElement);

        return (
            <div
                ref={ref}
                className={clsx("news-card", isDragging && "is-dragging")}
                data-health={healthStatus}
                aria-label={`${dataSources[id].name}新闻`}
                style={{
                    transformOrigin: "50% 50%",
                    ...style,
                }}
                {...props}
            >
                {inView && <NewsCard id={id} healthStatus={healthStatus} setHandleRef={setHandleRef} />}
            </div>
        );
    }
);

function NewsCard({ id, healthStatus, setHandleRef }: NewsCardProps) {
    const { data, isFetching, isError, refetch } = useNewsSource(id);
    const hasItems = !!data?.items?.length;

    return (
        <>
            <CardHeader
                id={id}
                data={data}
                healthStatus={healthStatus}
                isFetching={isFetching}
                isError={isError}
                setHandleRef={setHandleRef}
            />

            <OverlayScrollbar
                className="news-card-scroll"
                aria-busy={isFetching && !hasItems}
                options={{
                    overflow: { x: "hidden" },
                }}
                defer
            >
                <div className="min-h-full">
                    {hasItems ? (
                        RenderNewsList(id, data.items)
                    ) : (
                        <CardState
                            id={id}
                            sourceStatus={data?.status}
                            healthStatus={healthStatus}
                            isError={isError}
                            isFetching={isFetching}
                            onRetry={() => void refetch()}
                        />
                    )}
                </div>
            </OverlayScrollbar>
        </>
    );
}

function CardState({
    id,
    sourceStatus,
    healthStatus,
    isError,
    isFetching,
    onRetry,
}: {
    id: SourceID;
    sourceStatus?: SourceResponse["status"];
    healthStatus?: SourceHealthStatus;
    isError: boolean;
    isFetching: boolean;
    onRetry: () => void;
}) {
    const ds = dataSources[id];
    const message = getCardStateMessage({ sourceStatus, healthStatus, isError, isFetching });

    return (
        <div className="min-h-[360px] flex flex-col items-center justify-center px-5 py-8 text-center">
            <div
                className={clsx(
                    "mb-4 flex h-12 w-12 items-center justify-center rounded-full text-2xl",
                    message.tone === "danger"
                        ? "bg-red-500/10 text-red-500 dark:text-red-400"
                        : message.tone === "warning"
                          ? "bg-amber-500/12 text-amber-600 dark:text-amber-300"
                          : `bg-${ds.color}-500/12 color-${ds.color}-500 dark:color-${ds.color}`
                )}
            >
                <span
                    className={clsx(isFetching ? "i-ph:spinner-duotone motion-safe:animate-spin" : message.icon)}
                    aria-hidden="true"
                />
            </div>
            <div
                className="text-sm font-semibold text-zinc-800 dark:text-zinc-200"
                role={isError ? "status" : undefined}
            >
                {message.title}
            </div>
            <div className="mt-2 max-w-58 text-xs leading-5 text-zinc-600 dark:text-zinc-500">
                {message.description}
            </div>
            {(isError || healthStatus === "failing" || sourceStatus === "empty") && (
                <button
                    type="button"
                    className="mt-5 rounded-full bg-cyan-500 px-4 py-2 text-sm text-zinc-900 font-semibold transition-all hover:bg-cyan-400 disabled:cursor-wait disabled:opacity-60"
                    disabled={isFetching}
                    onClick={onRetry}
                >
                    {isFetching ? "获取中..." : "重新获取"}
                </button>
            )}
        </div>
    );
}

function getCardStateMessage({
    sourceStatus,
    healthStatus,
    isError,
    isFetching,
}: {
    sourceStatus?: SourceResponse["status"];
    healthStatus?: SourceHealthStatus;
    isError: boolean;
    isFetching: boolean;
}) {
    if (isError) {
        return {
            title: "暂时获取失败",
            description: "此来源暂时没有可用内容。其他来源仍可阅读。",
            icon: "i-ph:warning-circle-duotone",
            tone: "danger" as const,
        };
    }

    if (isFetching) {
        return {
            title: "正在拉取最新内容",
            description: "首次加载可能需要几秒钟，请稍等片刻。",
            icon: "i-ph:spinner-duotone",
            tone: "info" as const,
        };
    }

    if (sourceStatus === "empty") {
        return {
            title: "源站暂无有效内容",
            description: "本次请求成功，但没有返回可展示条目。稍后可以重新检查这个来源。",
            icon: "i-ph:tray-duotone",
            tone: "info" as const,
        };
    }

    if (healthStatus === "failing") {
        return {
            title: "数据源正在观察中",
            description: "最近几次采样不稳定，当前没有可展示的内容。",
            icon: "i-ph:heartbeat-duotone",
            tone: "warning" as const,
        };
    }

    return {
        title: "暂无新内容",
        description: "这个数据源当前没有返回可展示条目，稍后会自动再次检查。",
        icon: "i-ph:tray-duotone",
        tone: "info" as const,
    };
}

/**
 * 渲染不同卡片类型的新闻
 * @param id
 * @param items
 */
function RenderNewsList(id: SourceID, items: any[]) {
    switch (dataSources[id].type) {
        case "hottest":
            return <NewsListHot id={id} items={items} />;
        case "realtime":
            return <NewsListTimeLine id={id} items={items} />;
        default:
            return <NewsListHot id={id} items={items} />;
    }
}

function DiffNumber({ diff }: { diff: number }) {
    const [shown, setShown] = useState(true);
    useEffect(() => {
        setShown(true);
        const timer = setTimeout(() => {
            setShown(false);
        }, 5000);
        return () => clearTimeout(timer);
    }, [setShown, diff]);

    return (
        <AnimatePresence>
            {shown && (
                <motion.span
                    initial={{ opacity: 0, y: -15 }}
                    animate={{ opacity: 0.5, y: -7 }}
                    exit={{ opacity: 0, y: -15 }}
                    className={clsx("absolute left-0 text-xs", diff < 0 ? "text-green" : "text-red")}
                >
                    {diff > 0 ? `+${diff}` : diff}
                </motion.span>
            )}
        </AnimatePresence>
    );
}

function ExtraInfo({ item }: { item: NewsItem }) {
    const { info, icon } = item.extra ?? {};
    if (info) return <>{info}</>;
    if (!icon) return null;

    const { url, scale } = typeof icon === "string" ? { url: icon } : icon;
    let imageUrl: URL;
    try {
        // Keep protocol-relative CDN URLs, but never resolve cached proxy paths against the app origin.
        imageUrl = new URL(url.startsWith("//") ? `https:${url}` : url);
    } catch {
        return null;
    }
    if (imageUrl.protocol !== "https:" || imageUrl.username || imageUrl.password) return null;

    return (
        <img
            key={imageUrl.href}
            referrerPolicy="no-referrer"
            src={imageUrl.href}
            style={{ transform: `scale(${scale ?? 1})` }}
            className="h-4 inline mt--1"
            onError={(e) => (e.currentTarget.style.display = "none")}
            alt=""
        />
    );
}

function ReadBadge() {
    return (
        <span className="ml-1 inline-flex items-center gap-0.5 rounded bg-zinc-200/75 px-1.5 py-0.5 text-[10px] leading-none text-zinc-500 dark:bg-zinc-800/70 dark:text-zinc-500">
            <span className="i-ph:check-duotone text-xs" aria-hidden="true" />
            <span>已读</span>
        </span>
    );
}

function NewsUpdatedTime({ date }: { date: string | number }) {
    const relativeTime = useRelativeTime(date);
    return <>{relativeTime}</>;
}

function NewsListHot({ id, items }: { id: SourceID; items: NewsItem[] }) {
    const { width } = useWindowSize();
    const { history, addHistory } = useHistory();
    const { isHiddenUrl } = useReadingState();
    const readUrls = useMemo(() => new Set(history.map((item) => normalizeReadingStateUrl(item.url))), [history]);
    const sourceName = dataSources[id]?.name ?? id;
    const visibleItems = useMemo(() => items.filter((item) => !isHiddenUrl(item.url)), [isHiddenUrl, items]);
    const handleClick = useCallback(
        (item: NewsItem) => {
            addHistory(id, item.id, item.title, item.url);
        },
        [id, addHistory]
    );
    return (
        <ol className="news-list">
            {visibleItems?.map((item, i) => {
                const isRead = readUrls.has(normalizeReadingStateUrl(item.url));

                return (
                    <li key={item.id} title={item.extra?.hover} className={clsx("news-row", isRead && "is-read")}>
                        <span className={clsx("news-rank", i < 3 && "is-leading")}>{i + 1}</span>
                        {!!item.extra?.diff && <DiffNumber diff={item.extra.diff} />}
                        <NewsLink
                            href={item.url}
                            preferredHref={width < 768 ? item.mobileUrl : undefined}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="news-link"
                            onClick={() => handleClick(item)}
                        >
                            <span className="news-title">{item.title}</span>
                            <span className="news-meta">
                                <ExtraInfo item={item} />
                                {isRead && <ReadBadge />}
                            </span>
                        </NewsLink>
                        <ReadingStateActions
                            entry={{
                                newsId: item.id,
                                title: item.title,
                                url: item.url,
                                sourceId: id,
                                sourceName,
                            }}
                            className="news-row-actions"
                        />
                    </li>
                );
            })}
        </ol>
    );
}

function NewsListTimeLine({ id, items }: { id: SourceID; items: NewsItem[] }) {
    const { width } = useWindowSize();
    const { history, addHistory } = useHistory();
    const { isHiddenUrl } = useReadingState();
    const readUrls = useMemo(() => new Set(history.map((item) => normalizeReadingStateUrl(item.url))), [history]);
    const sourceName = dataSources[id]?.name ?? id;
    const visibleItems = useMemo(() => items.filter((item) => !isHiddenUrl(item.url)), [isHiddenUrl, items]);
    const handleClick = useCallback(
        (item: NewsItem) => {
            addHistory(id, item.id, item.title, item.url);
        },
        [id, addHistory]
    );
    return (
        <ol className="news-timeline">
            {visibleItems?.map((item) => {
                const isRead = readUrls.has(normalizeReadingStateUrl(item.url));

                return (
                    <li key={`${item.id}-${item.pubDate || item?.extra?.date || ""}`} className="timeline-entry">
                        <span className="flex items-center gap-1 text-zinc-700 dark:text-zinc-600 ml--1px">
                            <span className="">-</span>
                            <span className="text-xs text-zinc-600 dark:text-zinc-500">
                                {(item.pubDate || item?.extra?.date) && (
                                    <NewsUpdatedTime date={(item.pubDate || item?.extra?.date)!} />
                                )}
                            </span>
                            <span className="text-xs text-zinc-600 dark:text-zinc-500">
                                <ExtraInfo item={item} />
                                {isRead && <ReadBadge />}
                            </span>
                        </span>
                        <NewsLink
                            className={clsx(
                                "timeline-link",
                                "cursor-pointer [&_*]:cursor-pointer transition-all",
                                isRead && "bg-zinc-100/70 dark:bg-zinc-800/32"
                            )}
                            href={item.url}
                            preferredHref={width < 768 ? item.mobileUrl : undefined}
                            title={item.extra?.hover}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => handleClick(item)}
                        >
                            <span className={clsx("text-zinc-800 dark:text-zinc-300/90", isRead && "text-zinc-500")}>
                                {item.title}
                            </span>
                        </NewsLink>
                        <div className="ml-2 mt-1">
                            <ReadingStateActions
                                entry={{
                                    newsId: item.id,
                                    title: item.title,
                                    url: item.url,
                                    sourceId: id,
                                    sourceName,
                                }}
                            />
                        </div>
                    </li>
                );
            })}
        </ol>
    );
}
