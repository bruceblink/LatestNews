/** First-party packages included in the desktop app and enabled for new profiles. */
export const builtinCrawlerPlugins = [
    { id: "org.latestnews.pcbeta", sourceDirectory: "pcbeta" },
    { id: "org.latestnews.anquanke", sourceDirectory: "anquanke" },
    { id: "org.latestnews.4hou", sourceDirectory: "4hou" },
    { id: "org.latestnews.juejin", sourceDirectory: "juejin" },
    { id: "org.latestnews.hackernews", sourceDirectory: "hackernews" },
] as const;

/** Retired first-party packages must not reappear as dynamic channels on upgrade. */
export const isRetiredBuiltinCrawlerPlugin = (id: string) => id === "org.latestnews.freebuf";
