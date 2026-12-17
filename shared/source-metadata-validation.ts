import { z } from "zod";

import { columnIds } from "./types";
import { safeNewsUrl } from "./news-url-policy";
import { isDynamicSourceId } from "./dynamic-source-id";
import { runtimeSourceSchema } from "./runtime-source-catalog";

import type { SourceMetadataResponse, SourceMetadataItemResponse } from "./source-metadata";

const count = z.number().int().nonnegative();
const nonblank = z.string().refine((value) => value.trim().length > 0);
const sourceId = z
    .string()
    .refine((id) => /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(id) && (!id.startsWith("ext.") || isDynamicSourceId(id)));
const columnId = z.enum(columnIds);
const staticItemSchema = z.object({
    id: sourceId.refine((id) => !id.startsWith("ext.")),
    name: nonblank,
    interval: count.positive(),
    color: nonblank,
    type: z.enum(["normal", "hottest", "realtime"]),
    disabled: z.boolean(),
    column: columnId.optional(),
    columnName: z.string().optional(),
    title: z.string().optional(),
    description: z.string().optional(),
    home: z
        .string()
        .refine((value) => safeNewsUrl(value) !== undefined)
        .optional(),
    redirectTo: sourceId.optional(),
    disableReason: z.enum(["manual", "cloudflare"]).optional(),
});
const itemSchema = z
    .union([runtimeSourceSchema, staticItemSchema])
    .refine((item) => item.redirectTo !== item.id && (item.disableReason === undefined || item.disabled));

const directorySchema = z
    .object({
        data: z.object({
            sources: z.array(itemSchema),
            columns: z.array(z.object({ id: columnId, name: nonblank, sourceIds: z.array(sourceId) })),
        }),
        meta: z.object({
            generatedAt: count,
            sourceCount: count,
            redirectCount: count,
            disabledCount: count,
            columnCount: count,
        }),
    })
    .refine(({ data: { sources, columns }, meta }) => {
        const ids = new Set(sources.map((source) => source.id));
        return (
            ids.size === sources.length &&
            meta.sourceCount === sources.length &&
            meta.redirectCount === sources.filter((source) => source.redirectTo !== undefined).length &&
            meta.disabledCount === sources.filter((source) => source.disabled).length &&
            meta.columnCount === columns.length &&
            new Set(columns.map((column) => column.id)).size === columns.length &&
            sources.every((source) => !source.redirectTo || ids.has(source.redirectTo)) &&
            columns.every(
                (column) =>
                    new Set(column.sourceIds).size === column.sourceIds.length &&
                    column.sourceIds.every((id) => ids.has(id))
            )
        );
    });

const detailSchema = z
    .object({
        data: itemSchema,
        meta: z.object({
            generatedAt: count,
            sourceId,
            canonicalSourceId: sourceId,
            redirected: z.boolean(),
        }),
        errors: z.array(z.unknown()).length(0),
    })
    .refine(
        ({ data, meta }) =>
            data.id === meta.canonicalSourceId &&
            meta.redirected === (meta.sourceId !== meta.canonicalSourceId) &&
            data.redirectTo === undefined
    );

/** The directory must be coherent as a whole before it may replace a previous
 * catalog, including its built-in rows that the renderer does not register. */
export function projectSourceMetadataResponse(value: unknown): SourceMetadataResponse | undefined {
    const result = directorySchema.safeParse(value);
    return result.success ? (result.data as SourceMetadataResponse) : undefined;
}

/** Validate canonical identity, and bind it to the requested ID when known. */
export function projectSourceMetadataItemResponse(
    value: unknown,
    expectedSourceId?: string
): SourceMetadataItemResponse | undefined {
    const result = detailSchema.safeParse(value);
    if (!result.success || (expectedSourceId !== undefined && result.data.meta.sourceId !== expectedSourceId)) {
        return undefined;
    }
    return result.data as SourceMetadataItemResponse;
}
