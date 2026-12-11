import type {
  PaginatedRawConversationsResponse,
  PaginatedRawMessagesResponse,
  PaginatedRawNotificationsResponse,
  RawConversation,
  RawMessage,
  RegisterDeviceTokenRequest,
  SendMessageRequest,
  UnreadCounts,
} from "@insta/contracts";
import { AppError, Errors, type ErrorCode } from "@insta/shared-errors";
import { REQUEST_ID_HEADER } from "@insta/shared-logger";
import { env } from "../env.js";

interface RequestMeta {
  requestId: string;
}

async function callRealtime<T>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  meta: RequestMeta,
  body?: unknown
): Promise<T> {
  const headers: Record<string, string> = {
    "x-internal-key": env.INTERNAL_API_KEY,
    [REQUEST_ID_HEADER]: meta.requestId,
  };
  if (body !== undefined) headers["content-type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(`${env.REALTIME_SERVICE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw Errors.unavailable("Realtime service is unreachable");
  }

  if (response.status === 204) return undefined as T;

  const payload = (await response.json().catch(() => null)) as
    | { error?: { code?: ErrorCode; message?: string; details?: unknown } }
    | T
    | null;

  if (!response.ok) {
    const err =
      payload && typeof payload === "object" && "error" in payload
        ? payload.error
        : undefined;
    throw new AppError(
      err?.code ?? "INTERNAL_SERVER_ERROR",
      err?.message ?? "Realtime service request failed",
      response.status,
      err?.details
    );
  }

  return payload as T;
}

export const realtimeClient = {
  getOrCreateDirect: (
    viewerId: string,
    targetUserId: string,
    meta: RequestMeta
  ) =>
    callRealtime<RawConversation>(
      "POST",
      "/internal/chat/conversations/direct",
      meta,
      { viewerId, targetUserId }
    ),

  createGroup: (
    creatorId: string,
    body: { title: string; participantIds: string[] },
    meta: RequestMeta
  ) =>
    callRealtime<RawConversation>(
      "POST",
      "/internal/chat/conversations/group",
      meta,
      { creatorId, ...body }
    ),

  listConversations: (
    userId: string,
    params: { limit: number; cursor?: string },
    meta: RequestMeta
  ) => {
    const qs = new URLSearchParams({ limit: String(params.limit) });
    if (params.cursor) qs.set("cursor", params.cursor);
    return callRealtime<PaginatedRawConversationsResponse>(
      "GET",
      `/internal/chat/users/${userId}/conversations?${qs.toString()}`,
      meta
    );
  },

  listMessages: (
    conversationId: string,
    params: { viewerId: string; limit: number; cursor?: string },
    meta: RequestMeta
  ) => {
    const qs = new URLSearchParams({
      viewerId: params.viewerId,
      limit: String(params.limit),
    });
    if (params.cursor) qs.set("cursor", params.cursor);
    return callRealtime<PaginatedRawMessagesResponse>(
      "GET",
      `/internal/chat/conversations/${conversationId}/messages?${qs.toString()}`,
      meta
    );
  },

  sendMessage: (
    conversationId: string,
    senderId: string,
    body: SendMessageRequest,
    meta: RequestMeta
  ) =>
    callRealtime<RawMessage>(
      "POST",
      `/internal/chat/conversations/${conversationId}/messages`,
      meta,
      { senderId, ...body }
    ),

  markConversationRead: (
    conversationId: string,
    userId: string,
    lastReadMessageId: string | undefined,
    meta: RequestMeta
  ) =>
    callRealtime<{ lastReadAt: string; lastReadMessageId: string | null }>(
      "POST",
      `/internal/chat/conversations/${conversationId}/read`,
      meta,
      { userId, lastReadMessageId }
    ),

  listNotifications: (
    userId: string,
    params: { limit: number; cursor?: string },
    meta: RequestMeta
  ) => {
    const qs = new URLSearchParams({ limit: String(params.limit) });
    if (params.cursor) qs.set("cursor", params.cursor);
    return callRealtime<PaginatedRawNotificationsResponse>(
      "GET",
      `/internal/notifications/${userId}?${qs.toString()}`,
      meta
    );
  },

  markAllNotificationsRead: (userId: string, meta: RequestMeta) =>
    callRealtime<void>(
      "POST",
      `/internal/notifications/${userId}/read-all`,
      meta
    ),

  getUnreadCounts: (userId: string, meta: RequestMeta) =>
    callRealtime<UnreadCounts>(
      "GET",
      `/internal/unread-counts/${userId}`,
      meta
    ),

  registerDeviceToken: (
    userId: string,
    body: RegisterDeviceTokenRequest,
    meta: RequestMeta
  ) =>
    callRealtime<void>(
      "POST",
      `/internal/devices/${userId}/push-token`,
      meta,
      body
    ),

  unregisterDeviceToken: (userId: string, token: string, meta: RequestMeta) =>
    callRealtime<void>(
      "DELETE",
      `/internal/devices/${userId}/push-token`,
      meta,
      { token }
    ),
};