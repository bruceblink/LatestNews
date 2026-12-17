function record(value: unknown): Record<string, unknown> | undefined {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function isCount(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function validError(value: unknown) {
    const error = record(value);
    return Boolean(
        error &&
        typeof error.message === "string" &&
        error.message.trim() &&
        (error.sourceId === undefined || typeof error.sourceId === "string") &&
        (error.code === undefined || typeof error.code === "string")
    );
}

export type NewsInsightsEnvelopeState = "complete" | "partial" | "empty" | "unavailable";

/**
 * Validate only the common snapshot envelope. Malformed individual panels are
 * isolated by their display validators; persisted snapshots additionally use
 * their existing structural projection. Unknown numeric display times remain
 * unknown, but both producer timestamps must describe the same snapshot.
 */
export function classifyNewsInsightsEnvelope(value: unknown): NewsInsightsEnvelopeState | undefined {
    const envelope = record(value);
    const data = record(envelope?.data);
    const meta = record(envelope?.meta);
    if (!data || !meta || !Array.isArray(envelope?.errors)) return undefined;
    const { generatedAt, requestedSourceCount, resolvedSourceCount, partial, omittedSourceIds } = meta;
    if (
        typeof generatedAt !== "number" ||
        !Number.isFinite(generatedAt) ||
        data.generatedAt !== generatedAt ||
        !isCount(requestedSourceCount) ||
        !isCount(resolvedSourceCount) ||
        resolvedSourceCount > requestedSourceCount ||
        !isCount(data.sourceCount) ||
        data.sourceCount !== resolvedSourceCount ||
        !isCount(data.itemCount) ||
        (resolvedSourceCount === 0 && data.itemCount !== 0) ||
        typeof partial !== "boolean" ||
        !Array.isArray(omittedSourceIds) ||
        omittedSourceIds.length !== requestedSourceCount - resolvedSourceCount ||
        partial !== omittedSourceIds.length > 0 ||
        !Array.from(omittedSourceIds).every(
            (id) => typeof id === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(id)
        ) ||
        new Set(omittedSourceIds).size !== omittedSourceIds.length ||
        !Array.from(envelope.errors).every(validError)
    ) {
        return undefined;
    }
    // Invalid request IDs and collector diagnostics can be reported outside
    // the omitted set. They do not imply that a resolved source is missing.
    if (resolvedSourceCount === 0) return requestedSourceCount || envelope.errors.length ? "unavailable" : "empty";
    return partial ? "partial" : "complete";
}
