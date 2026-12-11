import type {
  AuthResponse,
  FollowActionResponse,
  LoginRequest,
  MeProfile,
  PaginatedFollowRequestsResponse,
  PaginatedUsersResponse,
  ProfileView,
  RefreshRequest,
  RegisterRequest,
  UpdateProfileRequest,
  UserProfile,
  UserSummary,
} from "@insta/contracts";
import { AppError, Errors, type ErrorCode } from "@insta/shared-errors";
import { REQUEST_ID_HEADER } from "@insta/shared-logger";
import { env } from "../env.js";

interface RequestMeta {
  requestId: string;
  clientIp?: string;
}

async function callIdentity<T>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  meta: RequestMeta,
  body?: unknown
): Promise<T> {
  const headers: Record<string, string> = {
    "x-internal-key": env.INTERNAL_API_KEY,
    [REQUEST_ID_HEADER]: meta.requestId,
  };

  if (meta.clientIp) {
    headers["x-forwarded-for"] = meta.clientIp;
  }
  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }

  let response: Response;
  try {
    response = await fetch(`${env.IDENTITY_SERVICE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw Errors.unavailable("Identity service is unreachable");
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const payload = (await response.json().catch(() => null)) as
    | {
        error?: { code?: ErrorCode; message?: string; details?: unknown };
      }
    | T
    | null;

  if (!response.ok) {
    const err =
      payload && typeof payload === "object" && "error" in payload
        ? payload.error
        : undefined;
    throw new AppError(
      err?.code ?? "INTERNAL_SERVER_ERROR",
      err?.message ?? "Identity service request failed",
      response.status,
      err?.details
    );
  }

  return payload as T;
}

export const identityClient = {
  register: (body: RegisterRequest, meta: RequestMeta) =>
    callIdentity<AuthResponse>("POST", "/internal/auth/register", meta, body),

  login: (body: LoginRequest, meta: RequestMeta) =>
    callIdentity<AuthResponse>("POST", "/internal/auth/login", meta, body),

  refresh: (body: RefreshRequest, meta: RequestMeta) =>
    callIdentity<AuthResponse>("POST", "/internal/auth/refresh", meta, body),

  logout: (body: { userId: string; refreshToken: string }, meta: RequestMeta) =>
    callIdentity<void>("POST", "/internal/auth/logout", meta, body),

  getMe: (userId: string, meta: RequestMeta) =>
    callIdentity<MeProfile>("GET", `/internal/users/${userId}`, meta),

  updateMe: (userId: string, body: UpdateProfileRequest, meta: RequestMeta) =>
    callIdentity<MeProfile>("PATCH", `/internal/users/${userId}`, meta, body),

  getByHandle: (handle: string, meta: RequestMeta) =>
    callIdentity<UserProfile>(
      "GET",
      `/internal/users/by-handle/${encodeURIComponent(handle)}`,
      meta
    ),

  updateAvatar: (userId: string, avatarUrl: string, meta: RequestMeta) =>
    callIdentity<MeProfile>(
      "PATCH",
      `/internal/users/${userId}/avatar`,
      meta,
      { avatarUrl }
    ),

  getProfileViewByHandle: (
    handle: string,
    meta: RequestMeta,
    viewerId?: string
  ) => {
    const qs = viewerId ? `?viewerId=${encodeURIComponent(viewerId)}` : "";
    return callIdentity<ProfileView>(
      "GET",
      `/internal/profiles/by-handle/${encodeURIComponent(handle)}${qs}`,
      meta
    );
  },

  follow: (viewerId: string, targetId: string, meta: RequestMeta) =>
    callIdentity<FollowActionResponse>("POST", "/internal/social/follow", meta, {
      viewerId,
      targetId,
    }),

  unfollow: (viewerId: string, targetId: string, meta: RequestMeta) =>
    callIdentity<FollowActionResponse>(
      "POST",
      "/internal/social/unfollow",
      meta,
      { viewerId, targetId }
    ),

  listFollowRequests: (
    viewerId: string,
    params: { limit: number; cursor?: string },
    meta: RequestMeta
  ) => {
    const qs = new URLSearchParams({ limit: String(params.limit) });
    if (params.cursor) qs.set("cursor", params.cursor);
    return callIdentity<PaginatedFollowRequestsResponse>(
      "GET",
      `/internal/social/follow-requests/${viewerId}?${qs.toString()}`,
      meta
    );
  },

  respondFollowRequest: (
    viewerId: string,
    requesterId: string,
    action: "accept" | "reject",
    meta: RequestMeta
  ) =>
    callIdentity<void>(
      "POST",
      "/internal/social/follow-requests/respond",
      meta,
      { viewerId, requesterId, action }
    ),

  block: (viewerId: string, targetId: string, meta: RequestMeta) =>
    callIdentity<void>("POST", "/internal/social/block", meta, {
      viewerId,
      targetId,
    }),

  unblock: (viewerId: string, targetId: string, meta: RequestMeta) =>
    callIdentity<void>("POST", "/internal/social/unblock", meta, {
      viewerId,
      targetId,
    }),

  listFollowers: (
    targetId: string,
    params: { limit: number; cursor?: string; viewerId?: string },
    meta: RequestMeta
  ) => {
    const qs = new URLSearchParams({ limit: String(params.limit) });
    if (params.cursor) qs.set("cursor", params.cursor);
    if (params.viewerId) qs.set("viewerId", params.viewerId);
    return callIdentity<PaginatedUsersResponse>(
      "GET",
      `/internal/social/users/${targetId}/followers?${qs.toString()}`,
      meta
    );
  },

  listFollowing: (
    targetId: string,
    params: { limit: number; cursor?: string; viewerId?: string },
    meta: RequestMeta
  ) => {
    const qs = new URLSearchParams({ limit: String(params.limit) });
    if (params.cursor) qs.set("cursor", params.cursor);
    if (params.viewerId) qs.set("viewerId", params.viewerId);
    return callIdentity<PaginatedUsersResponse>(
      "GET",
      `/internal/social/users/${targetId}/following?${qs.toString()}`,
      meta
    );
  },

  getUsersBatch: async (userIds: string[], meta: RequestMeta) => {
    const uniqueIds = [...new Set(userIds)];
    if (uniqueIds.length === 0) return [] as UserSummary[];
    const res = await callIdentity<{ users: UserSummary[] }>(
      "POST",
      "/internal/users/batch",
      meta,
      { userIds: uniqueIds }
    );
    return res.users;
  },

  adjustPostsCount: (userId: string, delta: 1 | -1, meta: RequestMeta) =>
    callIdentity<void>("POST", `/internal/users/${userId}/posts-count`, meta, {
      delta,
    }),

  canViewUser: (
    targetId: string,
    meta: RequestMeta,
    viewerId?: string
  ) =>
    callIdentity<{
      allowed: boolean;
      reason?: "not_found" | "blocked" | "private";
    }>("POST", "/internal/social/can-view", meta, { targetId, viewerId }),

  getFollowingPartition: (viewerId: string, meta: RequestMeta) =>
    callIdentity<{ followingIds: string[]; celebrityFollowingIds: string[] }>(
      "GET",
      `/internal/social/users/${viewerId}/following-ids`,
      meta
    ),

  getBlockedIds: async (viewerId: string, meta: RequestMeta) => {
    const res = await callIdentity<{ blockedIds: string[] }>(
      "GET",
      `/internal/social/users/${viewerId}/blocked-ids`,
      meta
    );
    return res.blockedIds;
  },
};