import type {
  FeedIdsResponse,
  PaginatedRawPostsResponse,
  PostKind,
  SearchResponse,
} from "@insta/contracts";
import { AppError, Errors, type ErrorCode } from "@insta/shared-errors";
import { REQUEST_ID_HEADER } from "@insta/shared-logger";
import { env } from "../env.js";

interface RequestMeta {
  requestId: string;
}

async function callFeed<T>(
  method: "GET" | "POST",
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
    response = await fetch(`${env.FEED_SERVICE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw Errors.unavailable("Feed service is unreachable");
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
      err?.message ?? "Feed service request failed",
      response.status,
      err?.details
    );
  }

  return payload as T;
}

export const feedClient = {
  getHomeFeedIds: (
    viewerId: string,
    params: { limit: number; cursor?: string },
    meta: RequestMeta
  ) => {
    const qs = new URLSearchParams({ limit: String(params.limit) });
    if (params.cursor) qs.set("cursor", params.cursor);
    return callFeed<FeedIdsResponse>(
      "GET",
      `/internal/feed/home/${viewerId}?${qs.toString()}`,
      meta
    );
  },

  syncFollow: (
    viewerId: string,
    targetId: string,
    action: "follow" | "unfollow",
    meta: RequestMeta
  ) =>
    callFeed<void>("POST", "/internal/feed/sync-follow", meta, {
      viewerId,
      targetId,
      action,
    }),

  getExplore: (
    params: { kind?: PostKind; limit: number; cursor?: string; viewerId?: string },
    meta: RequestMeta
  ) => {
    const qs = new URLSearchParams({ limit: String(params.limit) });
    if (params.kind) qs.set("kind", params.kind);
    if (params.cursor) qs.set("cursor", params.cursor);
    if (params.viewerId) qs.set("viewerId", params.viewerId);
    return callFeed<PaginatedRawPostsResponse>(
      "GET",
      `/internal/explore?${qs.toString()}`,
      meta
    );
  },

  search: (
    params: { q: string; limit: number; viewerId?: string },
    meta: RequestMeta
  ) => {
    const qs = new URLSearchParams({
      q: params.q,
      limit: String(params.limit),
    });
    if (params.viewerId) qs.set("viewerId", params.viewerId);
    return callFeed<SearchResponse>(
      "GET",
      `/internal/search?${qs.toString()}`,
      meta
    );
  },
};