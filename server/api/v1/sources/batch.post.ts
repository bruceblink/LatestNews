import type { SourceBatchResponse } from "@shared/source-api";

import { z } from "zod";
import { publicSourceHttpError } from "#/utils/public-source-error";
import { readBody, createError, assertBodySize, defineEventHandler } from "h3";
import { parseSourceItemsSince, normalizeSourceItemsLimit } from "@shared/source-items";

import { hasSourceBatchSelector, resolveSourceBatchPayload } from "../../../utils/resolve-source-batch";

const MAX_SOURCE_BATCH_BODY_BYTES = 512 * 1024;
const selectorValueSchema = z.string().max(128);
const stringOrArraySchema = z.union([selectorValueSchema, z.array(selectorValueSchema).max(100)]);
const sourceBatchSchema = z.object({
    column: stringOrArraySchema.optional(),
    limit: z.union([z.string().max(128), z.number().finite()]).optional(),
    since: z.union([z.string().max(128), z.number().finite()]).optional(),
    latest: z.boolean().optional(),
    source: stringOrArraySchema.optional(),
    sources: z.array(selectorValueSchema).max(100).optional(),
    type: stringOrArraySchema.optional(),
});

export default defineEventHandler(async (event): Promise<SourceBatchResponse> => {
    try {
        // 限制公开批量接口的请求体，避免无效选择器占用过多解析和响应资源。
        assertBodySize(event, MAX_SOURCE_BATCH_BODY_BYTES);
        const parsedBody = sourceBatchSchema.safeParse(await readBody(event));
        if (!parsedBody.success) {
            throw createError({
                statusCode: 400,
                message: "Invalid source batch payload",
            });
        }

        const payload = parsedBody.data;
        if (!hasSourceBatchSelector(payload)) {
            throw createError({
                statusCode: 400,
                message: "At least one source selector is required",
            });
        }
        if (payload.since !== undefined && parseSourceItemsSince(payload.since) === undefined) {
            throw createError({ statusCode: 400, message: "Invalid source batch since value" });
        }
        if (payload.limit !== undefined && normalizeSourceItemsLimit(payload.limit) === undefined) {
            throw createError({ statusCode: 400, message: "Invalid source batch limit" });
        }

        return await resolveSourceBatchPayload(payload, {
            event,
            signal: event.req.signal,
            background: (pending) => event.waitUntil(pending),
            preferCached: true,
        });
    } catch (error) {
        throw publicSourceHttpError(error);
    }
});
