import { readFileSync } from "node:fs";
// Keep smoke-test D1 bindings local, and support both supported Miniflare APIs.
import { join, resolve } from "node:path";
import { createRequire } from "node:module";

const config = JSON.parse(readFileSync(new URL("../../wrangler.json", import.meta.url), "utf8"));

export function loadIsolatedMiniflare(directory = process.env.LATESTNEWS_MINIFLARE_DIR) {
    if (!directory) throw new Error("Set LATESTNEWS_MINIFLARE_DIR to an isolated Miniflare installation.");
    const { Miniflare, convertV4MiniflareOptions } = createRequire(join(resolve(directory), "package.json"))(
        "miniflare"
    );

    return class IsolatedMiniflare extends Miniflare {
        constructor(input) {
            if (typeof input.d1Persist !== "string") {
                throw new Error("An isolated D1 persistence directory is required.");
            }
            if (!input.d1Databases || Object.values(input.d1Databases).some((id) => typeof id !== "string")) {
                throw new Error("Smoke tests require local string D1 fixture bindings.");
            }
            const options = {
                ...input,
                ...(input.compatibilityDate === config.compatibility_date
                    ? { compatibilityFlags: config.compatibility_flags }
                    : {}),
            };
            if (typeof convertV4MiniflareOptions !== "function") {
                super(options);
                return;
            }
            // The v5 converter cannot represent the old external loopback
            // sentinel. A closed fetcher preserves the no-upstream policy.
            const blocked = options.outboundService?.external?.address === "127.0.0.1:1";
            const converted = convertV4MiniflareOptions({
                ...options,
                ...(blocked
                    ? {
                          outboundService: async () =>
                              new Response("Isolated fixture: outbound disabled", { status: 503 }),
                      }
                    : {}),
            });
            // v5 uses a shared resource persistence root rather than d1Persist.
            super({ ...converted, resourcePersistencePath: options.d1Persist });
        }
    };
}
