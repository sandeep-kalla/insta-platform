import { AppError, Errors } from "@insta/shared-errors";
import { REQUEST_ID_HEADER } from "@insta/shared-logger";
import { env } from "../env.js";
async function callRealtime(method, path, meta, body) {
    const headers = {
        "x-internal-key": env.INTERNAL_API_KEY,
        [REQUEST_ID_HEADER]: meta.requestId,
    };
    if (body !== undefined)
        headers["content-type"] = "application/json";
    let response;
    try {
        response = await fetch(`${env.REALTIME_SERVICE_URL}${path}`, {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(5_000),
        });
    }
    catch {
        throw Errors.unavailable("Realtime service is unreachable");
    }
    if (response.status === 204)
        return undefined;
    const payload = (await response.json().catch(() => null));
    if (!response.ok) {
        const err = payload && typeof payload === "object" && "error" in payload
            ? payload.error
            : undefined;
        throw new AppError(err?.code ?? "INTERNAL_SERVER_ERROR", err?.message ?? "Realtime service request failed", response.status, err?.details);
    }
    return payload;
}
export const realtimeClient = {
    getOrCreateDirect: (viewerId, targetUserId, meta) => callRealtime("POST", "/internal/chat/conversations/direct", meta, { viewerId, targetUserId }),
    createGroup: (creatorId, body, meta) => callRealtime("POST", "/internal/chat/conversations/group", meta, { creatorId, ...body }),
    listConversations: (userId, params, meta) => {
        const qs = new URLSearchParams({ limit: String(params.limit) });
        if (params.cursor)
            qs.set("cursor", params.cursor);
        return callRealtime("GET", `/internal/chat/users/${userId}/conversations?${qs.toString()}`, meta);
    },
    listMessages: (conversationId, params, meta) => {
        const qs = new URLSearchParams({
            viewerId: params.viewerId,
            limit: String(params.limit),
        });
        if (params.cursor)
            qs.set("cursor", params.cursor);
        return callRealtime("GET", `/internal/chat/conversations/${conversationId}/messages?${qs.toString()}`, meta);
    },
    sendMessage: (conversationId, senderId, body, meta) => callRealtime("POST", `/internal/chat/conversations/${conversationId}/messages`, meta, { senderId, ...body }),
    markConversationRead: (conversationId, userId, lastReadMessageId, meta) => callRealtime("POST", `/internal/chat/conversations/${conversationId}/read`, meta, { userId, lastReadMessageId }),
    listNotifications: (userId, params, meta) => {
        const qs = new URLSearchParams({ limit: String(params.limit) });
        if (params.cursor)
            qs.set("cursor", params.cursor);
        return callRealtime("GET", `/internal/notifications/${userId}?${qs.toString()}`, meta);
    },
    markAllNotificationsRead: (userId, meta) => callRealtime("POST", `/internal/notifications/${userId}/read-all`, meta),
    getUnreadCounts: (userId, meta) => callRealtime("GET", `/internal/unread-counts/${userId}`, meta),
    registerDeviceToken: (userId, body, meta) => callRealtime("POST", `/internal/devices/${userId}/push-token`, meta, body),
    unregisterDeviceToken: (userId, token, meta) => callRealtime("DELETE", `/internal/devices/${userId}/push-token`, meta, { token }),
};
//# sourceMappingURL=realtime-client.js.map