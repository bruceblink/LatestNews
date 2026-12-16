import { createStore } from "jotai";
import { it, vi, expect, afterEach } from "vitest";

import { relativeTimeClockAtom } from "./useRelativeTime";

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

it("shares one clock, pauses hidden updates, resumes on visibility and cleans up the last subscriber", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
    const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
    vi.stubGlobal("document", document);
    const add = vi.spyOn(document, "addEventListener");
    const remove = vi.spyOn(document, "removeEventListener");
    const store = createStore();
    const subscriptions: Array<() => void> = [];
    try {
        for (let index = 0; index < 12; index++) {
            subscriptions.push(store.sub(relativeTimeClockAtom, () => {}));
        }
        expect(add).toHaveBeenCalledTimes(1);
        expect(add).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
        expect(vi.getTimerCount()).toBe(1);
        expect(store.get(relativeTimeClockAtom)).toBe(Date.now());

        vi.advanceTimersByTime(60_000);
        expect(store.get(relativeTimeClockAtom)).toBe(Date.now());
        const lastVisibleTick = store.get(relativeTimeClockAtom);
        document.visibilityState = "hidden";
        document.dispatchEvent(new Event("visibilitychange"));
        vi.advanceTimersByTime(120_000);
        expect(store.get(relativeTimeClockAtom)).toBe(lastVisibleTick);

        document.visibilityState = "visible";
        document.dispatchEvent(new Event("visibilitychange"));
        expect(store.get(relativeTimeClockAtom)).toBe(Date.now());

        while (subscriptions.length > 1) subscriptions.pop()!();
        expect(remove).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(1);
        subscriptions.pop()!();
        expect(remove).toHaveBeenCalledExactlyOnceWith("visibilitychange", add.mock.calls[0][1]);
        expect(vi.getTimerCount()).toBe(0);

        const previousTick = store.get(relativeTimeClockAtom);
        vi.advanceTimersByTime(60_000);
        document.dispatchEvent(new Event("visibilitychange"));
        expect(store.get(relativeTimeClockAtom)).toBe(previousTick);
    } finally {
        for (const unsubscribe of subscriptions) unsubscribe();
    }
});
