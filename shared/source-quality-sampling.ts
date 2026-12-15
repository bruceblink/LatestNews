import type { SourceResponseStatus } from "@shared/source-response-status";

import { articleTimestamp } from "./article-time";
import { validateSourceItemsResponse } from "./source-response-schema";

import type { SourceQualityDeployment } from "./source-quality-deployment";
import type { SourceQualityWatchlistEntry } from "./source-quality-watchlist";

export const SOURCE_QUALITY_RESPONSE_CONTRACT_VERSION = 1;
export const SOURCE_QUALITY_SAMPLE_TIMEOUT_MS = 20_000;
export const SOURCE_QUALITY_SAMPLE_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

export type SourceQualitySampleStatus = SourceResponseStatus | "http-error" | "invalid-response" | "error";

/** Identifies the sampling tool and schedule, independently of the remote deployment version. */
export interface SourceQualitySamplingRun {
    id: string;
    startedAt: number;
    commit: string;
    workingTreeDirty: boolean;
    nodeVersion: string;
    intervalMs: number;
    timeoutMs: number;
    responseContractVersion?: typeof SOURCE_QUALITY_RESPONSE_CONTRACT_VERSION;
    deployment?: SourceQualityDeployment;
}

export interface SourceQualitySampleRecord {
    sampledAt: number;
    origin: string;
    sourceId: string;
    kind: SourceQualityWatchlistEntry["kind"];
    purpose: string;
    durationMs: number;
    httpStatus?: number;
    status: SourceQualitySampleStatus;
    itemCount: number;
    newestPublishedAt?: number;
    freshnessMs?: number;
    error?: string;
    run?: SourceQualitySamplingRun;
    round?: number;
}

export interface SourceQualitySampleOptions {
    origin: string;
    timeoutMs?: number;
    maxResponseBytes?: number;
    fetchImpl?: typeof fetch;
    now?: () => number;
}

/** Validate a sampling origin before any request is made. */
export function normalizeSourceQualitySampleOrigin(origin: string): string {
    const url = new URL(origin);
    if (url.username || url.password || url.search || url.hash) {
        throw new Error("Sampling origin must not contain credentials, a query, or a fragment.");
    }
    if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocalhost(url.hostname))) {
        throw new Error("Sampling origin must use HTTPS; HTTP is allowed only for localhost.");
    }
    url.pathname = url.pathname.replace(/\/+$/, "");
    return url.toString().replace(/\/$/, "");
}

/** Sample one watchlist source without exposing authentication headers or unbounded response reads. */
export async function sampleSourceQuality(
    source: SourceQualityWatchlistEntry,
    options: SourceQualitySampleOptions
): Promise<SourceQualitySampleRecord> {
    const now = options.now ?? Date.now;
    const startedAt = now();
    const timeoutMs = options.timeoutMs ?? SOURCE_QUALITY_SAMPLE_TIMEOUT_MS;
    const maxResponseBytes = options.maxResponseBytes ?? SOURCE_QUALITY_SAMPLE_MAX_RESPONSE_BYTES;
    const fetchImpl = options.fetchImpl ?? fetch;
    const origin = normalizeSourceQualitySampleOrigin(options.origin);
    const url = `${origin}/api/v1/sources/${encodeURIComponent(source.id)}/items?latest=true&limit=30`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetchImpl(url, {
            headers: { accept: "application/json" },
            redirect: "error",
            signal: controller.signal,
        });
        if (!response.ok) {
            await response.body?.cancel().catch(() => undefined);
            return createRecord(source, origin, startedAt, now(), {
                httpStatus: response.status,
                status: "http-error",
                itemCount: 0,
                error: `HTTP ${response.status}`,
            });
        }

        let body: unknown;
        try {
            body = await readJson(response, maxResponseBytes);
        } catch (error) {
            if (error instanceof SyntaxError)
                return invalidResponseRecord(source, origin, startedAt, now(), response.status);
            throw error;
        }
        let parsed;
        try {
            parsed = validateSourceItemsResponse(body, source.id).data;
        } catch {
            return invalidResponseRecord(source, origin, startedAt, now(), response.status);
        }
        const sampledAt = now();
        const newestPublishedAt = getNewestPublishedAt(parsed.items, sampledAt);
        return createRecord(source, origin, startedAt, sampledAt, {
            httpStatus: response.status,
            status: parsed.status,
            itemCount: parsed.items.length,
            ...(newestPublishedAt !== undefined
                ? { newestPublishedAt, freshnessMs: sampledAt - newestPublishedAt }
                : {}),
        });
    } catch (error) {
        const message = controller.signal.aborted ? `timeout after ${timeoutMs} ms` : getErrorMessage(error);
        return createRecord(source, origin, startedAt, now(), {
            status: "error",
            itemCount: 0,
            error: message,
        });
    } finally {
        clearTimeout(timeout);
    }
}

function invalidResponseRecord(
    source: SourceQualityWatchlistEntry,
    origin: string,
    startedAt: number,
    sampledAt: number,
    httpStatus: number
) {
    return createRecord(source, origin, startedAt, sampledAt, {
        httpStatus,
        status: "invalid-response",
        itemCount: 0,
        error: "invalid source items response",
    });
}

function createRecord(
    source: SourceQualityWatchlistEntry,
    origin: string,
    startedAt: number,
    sampledAt: number,
    result: Omit<SourceQualitySampleRecord, "sampledAt" | "origin" | "sourceId" | "kind" | "purpose" | "durationMs">
): SourceQualitySampleRecord {
    return {
        sampledAt,
        origin,
        sourceId: source.id,
        kind: source.kind,
        purpose: source.purpose,
        durationMs: Math.max(0, sampledAt - startedAt),
        ...result,
    };
}

async function readJson(response: Response, maxResponseBytes: number): Promise<unknown> {
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > maxResponseBytes) {
        await response.body?.cancel().catch(() => undefined);
        throw new Error(`response exceeds ${maxResponseBytes} bytes`);
    }

    if (!response.body) {
        const text = await response.text();
        if (new TextEncoder().encode(text).byteLength > maxResponseBytes) {
            throw new Error(`response exceeds ${maxResponseBytes} bytes`);
        }
        return JSON.parse(text);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const chunks: string[] = [];
    let totalBytes = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            totalBytes += value.byteLength;
            if (totalBytes > maxResponseBytes) {
                await reader.cancel();
                throw new Error(`response exceeds ${maxResponseBytes} bytes`);
            }
            chunks.push(decoder.decode(value, { stream: true }));
        }
        chunks.push(decoder.decode());
        return JSON.parse(chunks.join(""));
    } finally {
        reader.releaseLock();
    }
}

function getNewestPublishedAt(items: readonly unknown[], sampledAt: number): number | undefined {
    const timestamps = items
        .filter(isRecord)
        .map((item) => articleTimestamp(item.pubDate))
        .filter((value): value is number => value !== null && value <= sampledAt);
    return timestamps.length ? Math.max(...timestamps) : undefined;
}

function isLocalhost(hostname: string) {
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "::1";
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getErrorMessage(error: unknown) {
    return error instanceof Error && error.message ? error.message : "unknown sampling error";
}
