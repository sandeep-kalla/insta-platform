import { env } from "../env.js";
export async function reportMediaResult(mediaId, result) {
    const response = await fetch(`${env.CONTENT_SERVICE_URL}/internal/media/${mediaId}/processing-result`, {
        method: "PATCH",
        headers: {
            "content-type": "application/json",
            "x-internal-key": env.INTERNAL_API_KEY,
        },
        body: JSON.stringify(result),
        signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new Error(`Failed to report processing result (${response.status}): ${text}`);
    }
}
//# sourceMappingURL=content-callback.js.map