import { atom, useAtomValue } from "jotai";
import { relativeTime, relativeTimeFromMilliseconds } from "@shared/utils.ts";

// One clock and visibility listener per store, shared by all mounted labels.
export const relativeTimeClockAtom = atom(0);

relativeTimeClockAtom.onMount = (set) => {
    const tick = () => {
        if (typeof document === "undefined" || document.visibilityState === "visible") {
            set(Date.now());
        }
    };
    tick();
    const timer = setInterval(tick, 60_000);
    if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", tick);
    }
    return () => {
        clearInterval(timer);
        if (typeof document !== "undefined") {
            document.removeEventListener("visibilitychange", tick);
        }
    };
};

export function useRelativeTime(timestamp: string | number) {
    // Subscribe to minute ticks, but derive from the current prop on every render.
    // Invalid replacements must not retain an earlier article's label.
    useAtomValue(relativeTimeClockAtom);
    return relativeTime(timestamp);
}

/** Insights publishes UTC milliseconds, not raw source timestamp values. */
export function useRelativePublicationTime(timestamp: unknown) {
    useAtomValue(relativeTimeClockAtom);
    return relativeTimeFromMilliseconds(timestamp, "elapsed");
}
