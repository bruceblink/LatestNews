import { it, vi, expect, describe, afterEach, beforeEach } from "vitest";

import { relativeTime, relativeTimeFromMilliseconds } from "./utils";

const now = Date.parse("2026-12-16T12:00:00Z");

describe("relative publication time", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(now);
    });
    afterEach(() => vi.useRealTimers());

    it.each([
        [now, "刚刚"],
        [now - 59_999, "刚刚"],
        [now - 60_000, "1分钟前"],
        [now - 3_600_000, "1小时前"],
        [(now - 300_000) / 1000, "5分钟前"],
        [String((now - 300_000) / 1000), "5分钟前"],
        [String(now - 300_000), "5分钟前"],
        ["2026-12-16T11:55:00Z", "5分钟前"],
        ["Wed, 16 Dec 2026 11:55:00 GMT", "5分钟前"],
    ])("formats %s using the shared parser", (input, expected) => {
        expect(relativeTime(input)).toBe(expected);
    });

    it.each([
        now + 1,
        now + 86_400_000,
        "2026-02-30T10:00:00Z",
        "2026-11-26T12:00:00",
        "2026-11-26T24:00:00Z",
        "",
        "not a date",
        0,
        -1,
        Infinity,
        NaN,
    ])("does not invent a relative label for %s", (input) => {
        expect(relativeTime(input)).toBeUndefined();
    });

    it("keeps the local calendar label for timestamps at least one day old", () => {
        const timestamp = now - 86_400_000;
        const date = new Date(timestamp);
        expect(relativeTime(timestamp)).toBe(`${date.getMonth() + 1}月${date.getDate()}日`);
    });
});

describe("normalized insight publication time", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(now);
    });
    afterEach(() => vi.useRealTimers());

    it.each([
        [now, "刚刚"],
        [now - 59_999, "刚刚"],
        [now - 60_000, "1 分钟前"],
        [now - 3_600_000, "1 小时前"],
        [now - 86_400_000, "1 天前"],
        [now - 2 * 86_400_000, "2 天前"],
    ])("preserves the elapsed display and exact milliseconds for %s", (timestamp, label) => {
        expect(relativeTimeFromMilliseconds(timestamp, "elapsed")).toEqual({ timestamp, label });
    });

    it("does not reinterpret already-normalized early Unix milliseconds as seconds", () => {
        const timestamp = 60_000;
        expect(relativeTimeFromMilliseconds(timestamp, "elapsed")).toEqual({
            timestamp,
            label: `${Math.floor((now - timestamp) / 86_400_000)} 天前`,
        });
    });

    it.each([
        now + 1,
        8_640_000_000_000_001,
        now - 0.5,
        0,
        -1,
        "2026-02-30T10:00:00Z",
        String(now),
        null,
        undefined,
        Infinity,
        NaN,
    ])("rejects non-displayable normalized value %s", (value) => {
        expect(relativeTimeFromMilliseconds(value, "elapsed")).toBeUndefined();
    });
});
