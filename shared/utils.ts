import { articleTimestamp } from "./article-time";

export function relativeTime(timestamp: string | number) {
    const parsed = articleTimestamp(timestamp);
    const now = Date.now();
    if (parsed === null || parsed > now) return undefined;
    const date = new Date(parsed);
    const diffInSeconds = (now - parsed) / 1000;
    const diffInMinutes = diffInSeconds / 60;
    const diffInHours = diffInMinutes / 60;

    if (diffInSeconds < 60) {
        return "刚刚";
    } else if (diffInMinutes < 60) {
        const minutes = Math.floor(diffInMinutes);
        return `${minutes}分钟前`;
    } else if (diffInHours < 24) {
        const hours = Math.floor(diffInHours);
        return `${hours}小时前`;
    } else {
        const month = date.getMonth() + 1;
        const day = date.getDate();
        return `${month}月${day}日`;
    }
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
