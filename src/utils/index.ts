import type { MaybePromise } from "@shared/type.util";

import { $fetch, type FetchOptions } from "ofetch";
import { resolveNewsApiBaseUrl } from "@shared/news-api-url";
import { readSourceResponseJson } from "@shared/source-response-body";

export function safeParseString<T = unknown>(str: string): T | "" {
    try {
        return JSON.parse(str) as T;
    } catch {
        return "";
    }
}

export class Timer {
    private timerId?: ReturnType<typeof setTimeout>;
    private start!: number;
    private remaining: number;
    private callback: () => MaybePromise<void>;

    constructor(callback: () => MaybePromise<void>, delay: number) {
        this.callback = callback;
        this.remaining = delay;
        this.resume();
    }

    pause() {
        clearTimeout(this.timerId);
        this.remaining -= Date.now() - this.start;
    }

    resume() {
        this.start = Date.now();
        clearTimeout(this.timerId);
        this.timerId = setTimeout(this.callback, this.remaining);
    }

    clear() {
        clearTimeout(this.timerId);
    }
}

export const myFetch = $fetch.create({
    timeout: 15000,
    retry: 0,
    baseURL: resolveNewsApiBaseUrl(import.meta.env.VITE_NEWS_API_URL, import.meta.env.LATESTNEWS_DESKTOP),
});

/** Keep the timeout active while consuming the body and validate size before JSON parsing. */
export async function fetchSourceJson(path: string, options: FetchOptions<"stream"> = {}): Promise<unknown> {
    const response = await myFetch.raw(path, {
        ...options,
        responseType: "stream",
        ignoreResponseError: true,
        signal: AbortSignal.timeout(15000),
    });
    return readSourceResponseJson(response);
}

export const apiFetch = $fetch.create({
    credentials: "include",
    timeout: 15000,
    retry: 0,
    baseURL: `${import.meta.env.VITE_API_URL}`,
});

export function isiOS() {
    return (
        ["iPad Simulator", "iPhone Simulator", "iPod Simulator", "iPad", "iPhone", "iPod"].includes(
            navigator.platform
        ) ||
        (navigator.userAgent.includes("Mac") && "ontouchend" in document)
    );
}
