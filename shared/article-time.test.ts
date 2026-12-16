import { it, expect, describe } from "vitest";

import { articleTimestamp, articleMilliseconds } from "./article-time";

describe("article publication timestamps", () => {
    it.each([
        ["2026-02-30", null],
        ["2026-02-29T12:00:00Z", null],
        ["2026-04-31T12:00:00+08:00", null],
        ["2026-11-26T24:00:00Z", null],
        ["2026-11-26T12:60:00Z", null],
        ["2026-11-26T12:00:60Z", null],
        ["2026-11-26T12:00:00+2460", null],
        ["2026-02-30 12:00:00 GMT", null],
        ["Mon, 30 Feb 2026 12:00:00 GMT", null],
        ["31 Apr 2026 12:00:00 +0800", null],
        ["2026-11-26T12:00:00", null],
        ["2026-11-26 12:00:00", null],
        ["11/26/2026 12:00 GMT", null],
        ["2026-13-01", null],
        ["2026-01-00", null],
        ["2026-11-26T12:00Z trailing GMT", null],
        ["2026-11-26T12:00:00+08", null],
        ["2026-11-26T12:00:00+08:60", null],
        ["2026-11-26T12:00:00+24:00", null],
        ["2026-11-26T12:00:00.123", null],
        ["2026-11-26T12:00:00.123+08:00", Date.UTC(2026, 10, 26, 4, 0, 0, 123)],
        ["2024-02-29", Date.UTC(2024, 1, 29)],
        ["2000-02-29T00:00:00Z", Date.UTC(2000, 1, 29)],
        ["2100-02-29T00:00:00Z", null],
        ["2024-02-29T00:30:00+0800", Date.UTC(2024, 1, 28, 16, 30)],
        ["2024-02-29T23:30:00-02:00", Date.UTC(2024, 2, 1, 1, 30)],
        ["2026-11-26t07:53:35.123456z", Date.UTC(2026, 10, 26, 7, 53, 35, 123)],
        ["2026-11-26T07:53Z", Date.UTC(2026, 10, 26, 7, 53)],
        ["2026-11-26 07:53:35 GMT", Date.UTC(2026, 10, 26, 7, 53, 35)],
        ["2026-11-26 15:53:35 +0800", Date.UTC(2026, 10, 26, 7, 53, 35)],
        ["Thu, 26 Nov 2026 07:53:35 GMT", Date.UTC(2026, 10, 26, 7, 53, 35)],
        ["26 Nov 26 09:53:35 +0200", Date.UTC(2026, 10, 26, 7, 53, 35)],
        ["26 Nov 2026 07:53 UTC", Date.UTC(2026, 10, 26, 7, 53)],
        [" Thu, 26 Nov 2026 07:53:35 GMT ", Date.UTC(2026, 10, 26, 7, 53, 35)],
    ])("validates calendar or clock %s", (input, expected) => {
        expect(articleTimestamp(input)).toBe(expected);
    });

    it("validates normalized milliseconds without guessing units or truncating values", () => {
        expect(articleMilliseconds(1)).toBe(1);
        expect(articleMilliseconds(60_000)).toBe(60_000);
        expect(articleMilliseconds(8_640_000_000_000_000)).toBe(8_640_000_000_000_000);
        for (const input of [0, -1, 0.5, "60000", null, undefined, Infinity, NaN, 8_640_000_000_000_001]) {
            expect(articleMilliseconds(input)).toBeNull();
        }
    });

    it("preserves numeric seconds, milliseconds, and millisecond truncation", () => {
        const now = Date.UTC(2026, 10, 26);
        expect(articleTimestamp(now)).toBe(now);
        expect(articleTimestamp(String(now))).toBe(now);
        expect(articleTimestamp(now / 1000)).toBe(now);
        expect(articleTimestamp(String(now / 1000))).toBe(now);
        expect(articleTimestamp(now + 0.5)).toBe(now);
        expect(articleTimestamp("0.0001")).toBeNull();
        expect(articleTimestamp(0)).toBeNull();
        expect(articleTimestamp(-1)).toBeNull();
        expect(articleTimestamp(Infinity)).toBeNull();
        expect(articleTimestamp(null)).toBeNull();
        expect(articleTimestamp(8_640_000_000_000_001)).toBeNull();
    });
});
