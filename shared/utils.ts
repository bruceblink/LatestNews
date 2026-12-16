import { articleTimestamp, articleMilliseconds } from "./article-time";

export function relativeTime(timestamp: string | number) {
    return relativeTimeFromMilliseconds(articleTimestamp(timestamp))?.label;
}

/** Format an already-normalized publication time, preserving its exact unit. */
export function relativeTimeFromMilliseconds(value: unknown, format: "calendar" | "elapsed" = "calendar") {
    const timestamp = articleMilliseconds(value);
    const now = Date.now();
    if (timestamp === null || timestamp > now) return undefined;

    const elapsed = now - timestamp;
    const minutes = Math.floor(elapsed / 60_000);
    const hours = Math.floor(elapsed / 3_600_000);
    const gap = format === "elapsed" ? " " : "";
    let label: string;
    if (minutes < 1) {
        label = "刚刚";
    } else if (minutes < 60) {
        label = `${minutes}${gap}分钟前`;
    } else if (hours < 24) {
        label = `${hours}${gap}小时前`;
    } else if (format === "elapsed") {
        label = `${Math.floor(elapsed / 86_400_000)} 天前`;
    } else {
        const date = new Date(timestamp);
        label = `${date.getMonth() + 1}月${date.getDate()}日`;
    }
    return { timestamp, label };
}

export function delay(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export function randomUUID() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
        return crypto.randomUUID(); // 原生 UUID
    }
    // fallback
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = Math.floor(Math.random() * 16);
        // eslint-disable-next-line no-bitwise
        const v = c === "x" ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

export function randomItem<T>(arr: T[]) {
    return arr[Math.floor(Math.random() * arr.length)];
}
