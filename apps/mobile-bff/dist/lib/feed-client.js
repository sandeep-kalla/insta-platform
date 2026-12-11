import { AppError, Errors } from "@insta/shared-errors";
import { REQUEST_ID_HEADER } from "@insta/shared-logger";
import { env } from "../env.js";
async function callFeed(method, path, meta, body) {
    const headers = {
        "x-internal-key": env.INTERNAL_API_KEY,
        [REQUEST_ID_HEADER]: meta.requestId,
    };
    if (body !== undefined)
        headers["content-type"] = "application/json";
    let response;
    try {
        response = await fetch(`${env.FEED_SERVICE_URL}${path}`, {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(5_000),
        });
    }
    catch {
        throw Errors.unavailable("Feed service is unreachable");
    }
    if (response.status === 204)
        return undefined;
    const payload = (await response.json().catch(() => null));
    if (!response.ok) {
        const err = payload && typeof payload === "object" && "error" in payload
            ? payload.error
            : undefined;
        throw new AppError(err?.code ?? "INTERNAL_SERVER_ERROR", err?.message ?? "Feed service request failed", response.status, err?.details);
    }
    return payload;
}
export const feedClient = {
    getHomeFeedIds: (viewerId, params, meta) => {
        const qs = new URLSearchParams({ limit: String(params.limit) });
        if (params.cursor)
            qs.set("cursor", params.cursor);
        return callFeed("GET", `/internal/feed/home/${viewerId}?${qs.toString()}`, meta);
    },
    syncFollow: (viewerId, targetId, action, meta) => callFeed("POST", "/internal/feed/sync-follow", meta, {
        viewerId,
        targetId,
        action,
    }),
    getExplore: (params, meta) => {
        const qs = new URLSearchParams({ limit: String(params.limit) });
        if (params.kind)
            qs.set("kind", params.kind);
        if (params.cursor)
            qs.set("cursor", params.cursor);
        if (params.viewerId)
            qs.set("viewerId", params.viewerId);
        return callFeed("GET", `/internal/explore?${qs.toString()}`, meta);
    },
    search: (params, meta) => {
        const qs = new URLSearchParams({
            q: params.q,
            limit: String(params.limit),
        });
        if (params.viewerId)
            qs.set("viewerId", params.viewerId);
        return callFeed("GET", `/internal/search?${qs.toString()}`, meta);
    },
};
//# sourceMappingURL=feed-client.js.map