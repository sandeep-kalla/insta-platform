import { AppError, Errors } from "@insta/shared-errors";
import { REQUEST_ID_HEADER } from "@insta/shared-logger";
import { env } from "../env.js";
async function callIdentity(method, path, meta, body) {
    const headers = {
        "x-internal-key": env.INTERNAL_API_KEY,
        [REQUEST_ID_HEADER]: meta.requestId,
    };
    if (meta.clientIp) {
        headers["x-forwarded-for"] = meta.clientIp;
    }
    if (body !== undefined) {
        headers["content-type"] = "application/json";
    }
    let response;
    try {
        response = await fetch(`${env.IDENTITY_SERVICE_URL}${path}`, {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(5_000),
        });
    }
    catch {
        throw Errors.unavailable("Identity service is unreachable");
    }
    if (response.status === 204) {
        return undefined;
    }
    const payload = (await response.json().catch(() => null));
    if (!response.ok) {
        const err = payload && typeof payload === "object" && "error" in payload
            ? payload.error
            : undefined;
        throw new AppError(err?.code ?? "INTERNAL_SERVER_ERROR", err?.message ?? "Identity service request failed", response.status, err?.details);
    }
    return payload;
}
export const identityClient = {
    register: (body, meta) => callIdentity("POST", "/internal/auth/register", meta, body),
    login: (body, meta) => callIdentity("POST", "/internal/auth/login", meta, body),
    refresh: (body, meta) => callIdentity("POST", "/internal/auth/refresh", meta, body),
    logout: (body, meta) => callIdentity("POST", "/internal/auth/logout", meta, body),
    getMe: (userId, meta) => callIdentity("GET", `/internal/users/${userId}`, meta),
    updateMe: (userId, body, meta) => callIdentity("PATCH", `/internal/users/${userId}`, meta, body),
    getByHandle: (handle, meta) => callIdentity("GET", `/internal/users/by-handle/${encodeURIComponent(handle)}`, meta),
    updateAvatar: (userId, avatarUrl, meta) => callIdentity("PATCH", `/internal/users/${userId}/avatar`, meta, { avatarUrl }),
    getProfileViewByHandle: (handle, meta, viewerId) => {
        const qs = viewerId ? `?viewerId=${encodeURIComponent(viewerId)}` : "";
        return callIdentity("GET", `/internal/profiles/by-handle/${encodeURIComponent(handle)}${qs}`, meta);
    },
    follow: (viewerId, targetId, meta) => callIdentity("POST", "/internal/social/follow", meta, {
        viewerId,
        targetId,
    }),
    unfollow: (viewerId, targetId, meta) => callIdentity("POST", "/internal/social/unfollow", meta, { viewerId, targetId }),
    listFollowRequests: (viewerId, params, meta) => {
        const qs = new URLSearchParams({ limit: String(params.limit) });
        if (params.cursor)
            qs.set("cursor", params.cursor);
        return callIdentity("GET", `/internal/social/follow-requests/${viewerId}?${qs.toString()}`, meta);
    },
    respondFollowRequest: (viewerId, requesterId, action, meta) => callIdentity("POST", "/internal/social/follow-requests/respond", meta, { viewerId, requesterId, action }),
    block: (viewerId, targetId, meta) => callIdentity("POST", "/internal/social/block", meta, {
        viewerId,
        targetId,
    }),
    unblock: (viewerId, targetId, meta) => callIdentity("POST", "/internal/social/unblock", meta, {
        viewerId,
        targetId,
    }),
    listFollowers: (targetId, params, meta) => {
        const qs = new URLSearchParams({ limit: String(params.limit) });
        if (params.cursor)
            qs.set("cursor", params.cursor);
        if (params.viewerId)
            qs.set("viewerId", params.viewerId);
        return callIdentity("GET", `/internal/social/users/${targetId}/followers?${qs.toString()}`, meta);
    },
    listFollowing: (targetId, params, meta) => {
        const qs = new URLSearchParams({ limit: String(params.limit) });
        if (params.cursor)
            qs.set("cursor", params.cursor);
        if (params.viewerId)
            qs.set("viewerId", params.viewerId);
        return callIdentity("GET", `/internal/social/users/${targetId}/following?${qs.toString()}`, meta);
    },
    getUsersBatch: async (userIds, meta) => {
        const uniqueIds = [...new Set(userIds)];
        if (uniqueIds.length === 0)
            return [];
        const res = await callIdentity("POST", "/internal/users/batch", meta, { userIds: uniqueIds });
        return res.users;
    },
    adjustPostsCount: (userId, delta, meta) => callIdentity("POST", `/internal/users/${userId}/posts-count`, meta, {
        delta,
    }),
    canViewUser: (targetId, meta, viewerId) => callIdentity("POST", "/internal/social/can-view", meta, { targetId, viewerId }),
    getFollowingPartition: (viewerId, meta) => callIdentity("GET", `/internal/social/users/${viewerId}/following-ids`, meta),
    getBlockedIds: async (viewerId, meta) => {
        const res = await callIdentity("GET", `/internal/social/users/${viewerId}/blocked-ids`, meta);
        return res.blockedIds;
    },
};
//# sourceMappingURL=identity-client.js.map