const MAX_TIMESTAMP = 8_640_000_000_000_000;
const calendarDateTime =
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)? ?(Z|GMT|UTC|[+-]\d{2}:?\d{2}))?$/i;
const rssDateTime =
    /^(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s+)?(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{2}|\d{4})\s+(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?\s+(GMT|UTC|[+-]\d{4})$/i;
const monthNames = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Validate an already-normalized UTC millisecond value without guessing units. */
export function articleMilliseconds(value: unknown): number | null {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= MAX_TIMESTAMP
        ? value
        : null;
}

/**
 * Normalize publication times to integral UTC milliseconds. Numeric values below
 * 1e11 are seconds, matching the existing API convention. Accept calendar dates,
 * explicitly zoned ISO-style clocks and common RSS dates; never use host-local
 * parsing or allow Date.parse to roll a nonexistent day into the next month.
 */
export function articleTimestamp(value: unknown): number | null {
    if (typeof value !== "number" && typeof value !== "string") return null;
    const input = typeof value === "string" ? value.trim() : value;
    if (input === "") return null;
    const numeric = typeof input === "number" ? input : /^\d+(?:\.\d+)?$/.test(input) ? Number(input) : NaN;
    let timestamp: number;
    if (Number.isFinite(numeric)) {
        timestamp = numeric < 100_000_000_000 ? numeric * 1000 : numeric;
    } else if (typeof input === "string") {
        timestamp = parseCalendarTimestamp(input);
    } else {
        return null;
    }
    return timestamp <= MAX_TIMESTAMP ? articleMilliseconds(Math.trunc(timestamp)) : null;
}

function parseCalendarTimestamp(input: string): number {
    const calendar = calendarDateTime.exec(input);
    if (calendar) {
        const [, year, month, day, hour = "0", minute = "0", second = "0", fraction = "", zone = "Z"] = calendar;
        return utcTimestamp(Number(year), Number(month), Number(day), hour, minute, second, fraction, zone);
    }

    const rss = rssDateTime.exec(input);
    if (rss) {
        const [, day, month, year, hour, minute, second = "0", fraction = "", zone] = rss;
        // Preserve the legacy RFC 822 two-digit year convention.
        const fullYear = year.length === 2 ? Number(year) + (Number(year) < 50 ? 2000 : 1900) : Number(year);
        return utcTimestamp(
            fullYear,
            monthNames.indexOf(month.toLowerCase()) + 1,
            Number(day),
            hour,
            minute,
            second,
            fraction,
            zone
        );
    }

    return NaN;
}

function utcTimestamp(
    year: number,
    month: number,
    day: number,
    hour: string,
    minute: string,
    second: string,
    fraction: string,
    zone: string
): number {
    // Years 0–99 cannot represent a positive Unix timestamp; Date.UTC would
    // otherwise silently interpret those years as 1900–1999.
    if (
        year < 100 ||
        month < 1 ||
        month > 12 ||
        day < 1 ||
        Number(hour) > 23 ||
        Number(minute) > 59 ||
        Number(second) > 59
    ) {
        return NaN;
    }

    const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const maximumDay = month === 2 ? (leapYear ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
    if (day > maximumDay) return NaN;

    let offsetMinutes = 0;
    const offset = /^([+-])(\d{2}):?(\d{2})$/.exec(zone);
    if (offset) {
        const [, sign, hours, minutes] = offset;
        if (Number(hours) > 23 || Number(minutes) > 59) return NaN;
        offsetMinutes = (Number(hours) * 60 + Number(minutes)) * (sign === "-" ? -1 : 1);
    }

    const milliseconds = Number(fraction.slice(0, 3).padEnd(3, "0"));
    return (
        Date.UTC(year, month - 1, day, Number(hour), Number(minute), Number(second), milliseconds) -
        offsetMinutes * 60_000
    );
}
