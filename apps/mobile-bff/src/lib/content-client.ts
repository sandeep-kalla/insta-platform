import type {
    CreateCommentRequest,
    CreatePostRequest,
  CreateStoryRequest,
  InitMediaUploadRequest,
  InitMediaUploadResponse,
  MediaAsset,
  PaginatedRawCommentsResponse,
  PaginatedRawPostsResponse,
  PaginatedRawStoryViewersResponse,
  PostKind,
  RawComment,
  RawPost,
  RawStory,
  ToggleBookmarkResponse,
  ToggleReactionResponse,
} from "@insta/contracts";
import { AppError, Errors, type ErrorCode } from "@insta/shared-errors";
import { REQUEST_ID_HEADER } from "@insta/shared-logger";
import { env } from "../env.js";

interface RequestMeta {
  requestId: string;
}

async function callContent<T>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  meta: RequestMeta,
  body?: unknown
): Promise<T> {
  const headers: Record<string, string> = {
    "x-internal-key": env.INTERNAL_API_KEY,
    [REQUEST_ID_HEADER]: meta.requestId,
  };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }

  let response: Response;
  try {
    response = await fetch(`${env.CONTENT_SERVICE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw Errors.unavailable("Content service is unreachable");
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
      err?.message ?? "Content service request failed",
      response.status,
      err?.details
    );
  }

  return payload as T;
}

export const contentClient = {
  presignUpload: (
    ownerId: string,
    body: InitMediaUploadRequest,
    meta: RequestMeta
  ) =>
    callContent<InitMediaUploadResponse>(
      "POST",
      "/internal/media/presign",
      meta,
      { ownerId, ...body }
    ),

  completeUpload: (ownerId: string, mediaId: string, meta: RequestMeta) =>
    callContent<MediaAsset>(
      "POST",
      `/internal/media/${mediaId}/complete`,
      meta,
      { ownerId }
    ),

  getMedia: (mediaId: string, meta: RequestMeta, ownerId?: string) => {
    const qs = ownerId ? `?ownerId=${encodeURIComponent(ownerId)}` : "";
    return callContent<MediaAsset>(
      "GET",
      `/internal/media/${mediaId}${qs}`,
      meta
    );
  },

  createPost: (authorId: string, body: CreatePostRequest, meta: RequestMeta) =>
    callContent<RawPost>("POST", "/internal/posts", meta, {
      authorId,
      ...body,
    }),

  getPost: (postId: string, meta: RequestMeta, viewerId?: string) => {
    const qs = viewerId ? `?viewerId=${encodeURIComponent(viewerId)}` : "";
    return callContent<RawPost>("GET", `/internal/posts/${postId}${qs}`, meta);
  },

  deletePost: (authorId: string, postId: string, meta: RequestMeta) =>
    callContent<void>("DELETE", `/internal/posts/${postId}`, meta, {
      authorId,
    }),

  listUserPosts: (
    authorId: string,
    params: { kind?: PostKind; limit: number; cursor?: string; viewerId?: string },
    meta: RequestMeta
  ) => {
    const qs = new URLSearchParams({ limit: String(params.limit) });
    if (params.kind) qs.set("kind", params.kind);
    if (params.cursor) qs.set("cursor", params.cursor);
    if (params.viewerId) qs.set("viewerId", params.viewerId);
    return callContent<PaginatedRawPostsResponse>(
      "GET",
      `/internal/users/${authorId}/posts?${qs.toString()}`,
      meta
    );
  },

  listHashtagPosts: (
    tag: string,
    params: { limit: number; cursor?: string; viewerId?: string },
    meta: RequestMeta
  ) => {
    const qs = new URLSearchParams({ limit: String(params.limit) });
    if (params.cursor) qs.set("cursor", params.cursor);
    if (params.viewerId) qs.set("viewerId", params.viewerId);
    return callContent<PaginatedRawPostsResponse>(
      "GET",
      `/internal/hashtags/${encodeURIComponent(tag)}/posts?${qs.toString()}`,
      meta
    );
  },

  listSavedPosts: (
    viewerId: string,
    params: { limit: number; cursor?: string },
    meta: RequestMeta
  ) => {
    const qs = new URLSearchParams({ limit: String(params.limit) });
    if (params.cursor) qs.set("cursor", params.cursor);
    return callContent<PaginatedRawPostsResponse>(
      "GET",
      `/internal/bookmarks/${viewerId}?${qs.toString()}`,
      meta
    );
  },

  likePost: (userId: string, postId: string, meta: RequestMeta) =>
    callContent<ToggleReactionResponse>(
      "POST",
      `/internal/posts/${postId}/like`,
      meta,
      { userId }
    ),

  unlikePost: (userId: string, postId: string, meta: RequestMeta) =>
    callContent<ToggleReactionResponse>(
      "DELETE",
      `/internal/posts/${postId}/like`,
      meta,
      { userId }
    ),

  bookmarkPost: (userId: string, postId: string, meta: RequestMeta) =>
    callContent<ToggleBookmarkResponse>(
      "POST",
      `/internal/posts/${postId}/bookmark`,
      meta,
      { userId }
    ),

  unbookmarkPost: (userId: string, postId: string, meta: RequestMeta) =>
    callContent<ToggleBookmarkResponse>(
      "DELETE",
      `/internal/posts/${postId}/bookmark`,
      meta,
      { userId }
    ),

  createComment: (
    authorId: string,
    postId: string,
    body: CreateCommentRequest,
    meta: RequestMeta
  ) =>
    callContent<RawComment>("POST", `/internal/posts/${postId}/comments`, meta, {
      authorId,
      ...body,
    }),

  listComments: (
    postId: string,
    params: { parentCommentId?: string; limit: number; cursor?: string },
    meta: RequestMeta
  ) => {
    const qs = new URLSearchParams({ limit: String(params.limit) });
    if (params.parentCommentId)
      qs.set("parentCommentId", params.parentCommentId);
    if (params.cursor) qs.set("cursor", params.cursor);
    return callContent<PaginatedRawCommentsResponse>(
      "GET",
      `/internal/posts/${postId}/comments?${qs.toString()}`,
      meta
    );
  },

  deleteComment: (actorId: string, commentId: string, meta: RequestMeta) =>
    callContent<void>("DELETE", `/internal/comments/${commentId}`, meta, {
      actorId,
    }),

  createStory: (
    authorId: string,
    body: CreateStoryRequest,
    meta: RequestMeta
  ) =>
    callContent<RawStory>("POST", "/internal/stories", meta, {
      authorId,
      ...body,
    }),

  getActiveStoriesByAuthors: (
    authorIds: string[],
    meta: RequestMeta,
    viewerId?: string
  ) =>
    callContent<{ items: RawStory[] }>(
      "POST",
      "/internal/stories/active-by-authors",
      meta,
      { authorIds, viewerId }
    ),

  getStoryMeta: (storyId: string, meta: RequestMeta) =>
    callContent<{ authorId: string; expired: boolean }>(
      "GET",
      `/internal/stories/${storyId}/meta`,
      meta
    ),

  recordStoryView: (storyId: string, viewerId: string, meta: RequestMeta) =>
    callContent<{ viewsCount: number }>(
      "POST",
      `/internal/stories/${storyId}/view`,
      meta,
      { viewerId }
    ),

  listStoryViewers: (
    storyId: string,
    ownerId: string,
    params: { limit: number; cursor?: string },
    meta: RequestMeta
  ) => {
    const qs = new URLSearchParams({
      ownerId,
      limit: String(params.limit),
    });
    if (params.cursor) qs.set("cursor", params.cursor);
    return callContent<PaginatedRawStoryViewersResponse>(
      "GET",
      `/internal/stories/${storyId}/viewers?${qs.toString()}`,
      meta
    );
  },

  deleteStory: (ownerId: string, storyId: string, meta: RequestMeta) =>
    callContent<void>("DELETE", `/internal/stories/${storyId}`, meta, {
      ownerId,
    }),

  getPostsBatch: async (
    postIds: string[],
    meta: RequestMeta,
    viewerId?: string
  ) => {
    if (postIds.length === 0) return [] as RawPost[];
    const res = await callContent<{ items: RawPost[] }>(
      "POST",
      "/internal/posts/batch",
      meta,
      { postIds, viewerId }
    );
    return res.items;
  },
};