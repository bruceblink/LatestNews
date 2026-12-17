import { it, expect, describe, afterEach } from "vitest";

import { createDynamicSourceId } from "./dynamic-source-id";
import { createSourceMetadataResponse, createSourceMetadataItemResponse } from "./source-metadata";
import { projectSourceMetadataResponse, projectSourceMetadataItemResponse } from "./source-metadata-validation";
import {
    clearRuntimeSourceCatalog,
    registerRuntimeSourceCatalog,
    createRuntimeSourceMetadataItem,
} from "./runtime-source-catalog";

const source = {
    id: "hackernews",
    name: "Hacker News",
    interval: 600_000,
    color: "slate",
    type: "normal",
    disabled: false,
};
const directory = {
    data: { sources: [source], columns: [{ id: "tech", name: "科技", sourceIds: [source.id] }] },
    meta: { generatedAt: 1, sourceCount: 1, redirectCount: 0, disabledCount: 0, columnCount: 1 },
};
const detail = {
    data: source,
    meta: { generatedAt: 1, sourceId: source.id, canonicalSourceId: source.id, redirected: false },
    errors: [],
};

describe("source metadata contracts", () => {
    afterEach(() => clearRuntimeSourceCatalog());

    it("accepts actual full and alias-inclusive producer directories, including registered runtime sources", () => {
        registerRuntimeSourceCatalog([
            createRuntimeSourceMetadataItem({
                id: createDynamicSourceId("config", "test"),
                name: "Configured",
                interval: 300_000,
                column: "tech",
            }),
        ]);
        for (const includeRedirects of [false, true]) {
            const result = createSourceMetadataResponse({ generatedAt: 1, includeRedirects });
            expect(projectSourceMetadataResponse(result)).toEqual(result);
            for (const item of result.data.sources) {
                const response = createSourceMetadataItemResponse({ sourceId: item.id, generatedAt: 1 });
                expect(projectSourceMetadataItemResponse(response, item.id)).toEqual(response);
            }
        }
    });

    it("accepts a genuine empty directory and overlapping column memberships", () => {
        const empty = {
            data: { sources: [], columns: [] },
            meta: { ...directory.meta, sourceCount: 0, columnCount: 0 },
        };
        expect(projectSourceMetadataResponse(empty)).toEqual(empty);
        const overlapping = {
            ...directory,
            data: {
                ...directory.data,
                columns: [...directory.data.columns, { id: "hottest", name: "热门", sourceIds: [source.id] }],
            },
            meta: { ...directory.meta, columnCount: 2 },
        };
        expect(projectSourceMetadataResponse(overlapping)).toEqual(overlapping);
    });

    it("accepts structurally valid future static IDs without registering them as plugins", () => {
        const future = { ...source, id: "future-source", home: "http://example.test" };
        const envelope = {
            ...directory,
            data: { sources: [future], columns: [] },
            meta: { ...directory.meta, columnCount: 0 },
        };
        expect(projectSourceMetadataResponse(envelope)).toEqual(envelope);
    });

    it.each([
        null,
        [],
        { ...directory, meta: undefined },
        { ...directory, data: { ...directory.data, sources: [null] } },
        { ...directory, data: { ...directory.data, sources: [{ ...source, id: "" }] } },
        { ...directory, data: { ...directory.data, sources: [{ ...source, name: " " }] } },
        { ...directory, data: { ...directory.data, sources: [{ ...source, interval: 0 }] } },
        { ...directory, data: { ...directory.data, sources: [{ ...source, interval: 1.5 }] } },
        { ...directory, data: { ...directory.data, sources: [{ ...source, disabled: "false" }] } },
        { ...directory, data: { ...directory.data, sources: [{ ...source, home: "file:///tmp/source" }] } },
        { ...directory, data: { ...directory.data, sources: [{ ...source, column: "not-a-column" }] } },
        { ...directory, data: { ...directory.data, sources: [{ ...source, disableReason: "manual" }] } },
        {
            ...directory,
            data: { ...directory.data, sources: [{ ...source, redirectTo: source.id }] },
            meta: { ...directory.meta, redirectCount: 1 },
        },
        {
            ...directory,
            data: { ...directory.data, sources: [{ ...source, redirectTo: "unknown" }] },
            meta: { ...directory.meta, redirectCount: 1 },
        },
        {
            ...directory,
            data: { ...directory.data, sources: [source, source] },
            meta: { ...directory.meta, sourceCount: 2 },
        },
        {
            ...directory,
            data: { ...directory.data, columns: [directory.data.columns[0], directory.data.columns[0]] },
            meta: { ...directory.meta, columnCount: 2 },
        },
        {
            ...directory,
            data: { ...directory.data, columns: [{ ...directory.data.columns[0], sourceIds: [source.id, source.id] }] },
        },
        {
            ...directory,
            data: { ...directory.data, columns: [{ ...directory.data.columns[0], sourceIds: ["other"] }] },
        },
        { ...directory, meta: { ...directory.meta, sourceCount: 2 } },
        { ...directory, meta: { ...directory.meta, disabledCount: 1 } },
        { ...directory, meta: { ...directory.meta, redirectCount: 1 } },
        { ...directory, meta: { ...directory.meta, columnCount: 0 } },
        { ...directory, meta: { ...directory.meta, generatedAt: Number.MAX_SAFE_INTEGER + 1 } },
        {
            ...directory,
            data: { sources: [{ ...source, id: "ext.config.test" }], columns: [] },
            meta: { ...directory.meta, columnCount: 0 },
        },
        {
            ...directory,
            data: { sources: [{ ...source, id: "ext.config..test", color: "primary" }], columns: [] },
            meta: { ...directory.meta, columnCount: 0 },
        },
    ])("rejects malformed directory %#", (value) => {
        expect(projectSourceMetadataResponse(value)).toBeUndefined();
    });

    it("accepts a valid alias but binds a detail response to the actual requested source", () => {
        expect(projectSourceMetadataItemResponse(detail, source.id)).toEqual(detail);
        expect(projectSourceMetadataItemResponse(detail, "weibo")).toBeUndefined();
        const alias = { ...detail, meta: { ...detail.meta, sourceId: "alias", redirected: true } };
        expect(projectSourceMetadataItemResponse(alias, "alias")).toEqual(alias);
    });

    it.each([
        { ...detail, errors: [null] },
        { ...detail, errors: undefined },
        { ...detail, meta: { ...detail.meta, canonicalSourceId: "weibo" } },
        { ...detail, meta: { ...detail.meta, redirected: true } },
        { ...detail, meta: { ...detail.meta, sourceId: "weibo" } },
        { ...detail, data: { ...detail.data, redirectTo: "weibo" } },
        { ...detail, data: { ...detail.data, id: "weibo" } },
        { ...detail, data: { ...detail.data, name: null } },
    ])("rejects malformed detail %#", (value) => {
        expect(projectSourceMetadataItemResponse(value)).toBeUndefined();
    });
});
