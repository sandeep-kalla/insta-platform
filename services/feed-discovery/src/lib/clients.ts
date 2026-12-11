import type {
  HashtagSearchItem,
  PaginatedRawPostsResponse,
  PostKind,
  UserSummary,
} from "@insta/contracts";
import { AppError, Errors, type ErrorCode } from "@insta/shared-errors";
import { REQUEST_ID_HEADER } from "@insta/shared-logger";
import { env } from "../env.js";

async function callService<T>(
  baseUrl: string,
  method: "GET" | "POST",
  path: string,
  requestId?: string,
  body?: unknown
): Promise<T> {
  const headers: Record<string, string> = {
    "x-internal-key": env.INTERNAL_API_KEY,
  };
  if (requestId) headers[REQUEST_ID_HEADER] = requestId;
  if (body !== undefined) headers["content-type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw Errors.unavailable("Downstream service is unreachable");
  }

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
      err?.message ?? "Downstream service request failed",
      response.status,
      err?.details
    );
  }

  return payload as T;
}

export const downstream = {
  getFollowerIds: (targetId: string, requestId?: string) =>
    callService<{ isCelebrity: boolean; followerIds: string[] }>(
      env.IDENTITY_SERVICE_URL,
      "GET",
      `/internal/social/users/${targetId}/follower-ids`,
      requestId
    ),

  getFollowingPartition: (viewerId: string, requestId?: string) =>
    callService<{ followingIds: string[]; celebrityFollowingIds: string[] }>(
      env.IDENTITY_SERVICE_URL,
      "GET",
      `/internal/social/users/${viewerId}/following-ids`,
      requestId
    ),

  searchUsers: (q: string, limit: number, viewerId?: string, requestId?: string) => {
    const qs = new URLSearchParams({ q, limit: String(limit) });
    if (viewerId) qs.set("viewerId", viewerId);
    return callService<{ users: UserSummary[] }>(
      env.IDENTITY_SERVICE_URL,
      "GET",
      `/internal/users/search?${qs.toString()}`,
      requestId
    );
  },

  getPostRefsByAuthors: (
    authorIds: string[],
    limit: number,
    requestId?: string
  ) =>
    callService<{
      items: Array<{ id: string; authorId: string; createdAt: string }>;
    }>(
      env.CONTENT_SERVICE_URL,
      "POST",
      "/internal/posts/refs-by-authors",
      requestId,
      { authorIds, limit }
    ),

  getExplorePosts: (
    params: { kind?: PostKind; limit: number; cursor?: string; viewerId?: string },
    requestId?: string
  ) => {
    const qs = new URLSearchParams({ limit: String(params.limit) });
    if (params.kind) qs.set("kind", params.kind);
    if (params.cursor) qs.set("cursor", params.cursor);
    if (params.viewerId) qs.set("viewerId", params.viewerId);
    return callService<PaginatedRawPostsResponse>(
      env.CONTENT_SERVICE_URL,
      "GET",
      `/internal/posts/explore?${qs.toString()}`,
      requestId
    );
  },

  searchHashtags: (q: string, limit: number, requestId?: string) => {
    const qs = new URLSearchParams({ q, limit: String(limit) });
    return callService<{ hashtags: HashtagSearchItem[] }>(
      env.CONTENT_SERVICE_URL,
      "GET",
      `/internal/hashtags/search?${qs.toString()}`,
      requestId
    );
  },
};