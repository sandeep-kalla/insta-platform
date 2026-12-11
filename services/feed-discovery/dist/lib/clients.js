import { AppError, Errors } from "@insta/shared-errors";
import { REQUEST_ID_HEADER } from "@insta/shared-logger";
import { env } from "../env.js";
async function callService(baseUrl, method, path, requestId, body) {
    const headers = {
        "x-internal-key": env.INTERNAL_API_KEY,
    };
    if (requestId)
        headers[REQUEST_ID_HEADER] = requestId;
    if (body !== undefined)
        headers["content-type"] = "application/json";
    let response;
    try {
        response = await fetch(`${baseUrl}${path}`, {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(5_000),
        });
    }
    catch {
        throw Errors.unavailable("Downstream service is unreachable");
    }
    const payload = (await response.json().catch(() => null));
    if (!response.ok) {
        const err = payload && typeof payload === "object" && "error" in payload
            ? payload.error
            : undefined;
        throw new AppError(err?.code ?? "INTERNAL_SERVER_ERROR", err?.message ?? "Downstream service request failed", response.status, err?.details);
    }
    return payload;
}
export const downstream = {
    getFollowerIds: (targetId, requestId) => callService(env.IDENTITY_SERVICE_URL, "GET", `/internal/social/users/${targetId}/follower-ids`, requestId),
    getFollowingPartition: (viewerId, requestId) => callService(env.IDENTITY_SERVICE_URL, "GET", `/internal/social/users/${viewerId}/following-ids`, requestId),
    searchUsers: (q, limit, viewerId, requestId) => {
        const qs = new URLSearchParams({ q, limit: String(limit) });
        if (viewerId)
            qs.set("viewerId", viewerId);
        return callService(env.IDENTITY_SERVICE_URL, "GET", `/internal/users/search?${qs.toString()}`, requestId);
    },
    getPostRefsByAuthors: (authorIds, limit, requestId) => callService(env.CONTENT_SERVICE_URL, "POST", "/internal/posts/refs-by-authors", requestId, { authorIds, limit }),
    getExplorePosts: (params, requestId) => {
        const qs = new URLSearchParams({ limit: String(params.limit) });
        if (params.kind)
            qs.set("kind", params.kind);
        if (params.cursor)
            qs.set("cursor", params.cursor);
        if (params.viewerId)
            qs.set("viewerId", params.viewerId);
        return callService(env.CONTENT_SERVICE_URL, "GET", `/internal/posts/explore?${qs.toString()}`, requestId);
    },
    searchHashtags: (q, limit, requestId) => {
        const qs = new URLSearchParams({ q, limit: String(limit) });
        return callService(env.CONTENT_SERVICE_URL, "GET", `/internal/hashtags/search?${qs.toString()}`, requestId);
    },
};
//# sourceMappingURL=clients.js.map