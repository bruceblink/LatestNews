/** Match the existing Electron proxy response budget; count decoded stream bytes, not just headers. */
export const MAX_SOURCE_RESPONSE_BYTES = 25 * 1024 * 1024;

export async function readSourceResponseJson(
    response: Response,
    maximumBytes = MAX_SOURCE_RESPONSE_BYTES
): Promise<unknown> {
    const contentLength = Number(response.headers.get("content-length"));
    if (!response.ok || contentLength > maximumBytes || !response.body) {
        void response.body?.cancel().catch(() => undefined);
        throw sourceResponseError(response.ok ? 502 : response.status);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const chunks: string[] = [];
    let bytes = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > maximumBytes) throw sourceResponseError(502);
            chunks.push(decoder.decode(value, { stream: true }));
        }
        chunks.push(decoder.decode());
        return JSON.parse(chunks.join(""));
    } catch {
        void reader.cancel().catch(() => undefined);
        throw sourceResponseError(502);
    } finally {
        reader.releaseLock();
    }
}

function sourceResponseError(status: number) {
    return Object.assign(new Error(status === 502 ? "新闻来源响应无效或超过资源上限。" : "HTTP " + status), {
        status,
        statusCode: status,
    });
}
