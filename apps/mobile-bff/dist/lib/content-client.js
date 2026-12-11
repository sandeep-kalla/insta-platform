import { AppError, Errors } from "@insta/shared-errors";
import { REQUEST_ID_HEADER } from "@insta/shared-logger";
import { env } from "../env.js";
async function callContent(method, path, meta, body) {
    const headers = {
        "x-internal-key": env.INTERNAL_API_KEY,
        [REQUEST_ID_HEADER]: meta.requestId,
    };
    if (body !== undefined) {
        headers["content-type"] = "application/json";
    }
    let response;
    try {
        response = await fetch(`${env.CONTENT_SERVICE_URL}${path}`, {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(5_000),
        });
    }
    catch {
        throw Errors.unavailable("Content service is unreachable");
    }
    if (response.status === 204)
        return undefined;
    const payload = (await response.json().catch(() => null));
    if (!response.ok) {
        const err = payload && typeof payload === "object" && "error" in payload
            ? payload.error
            : undefined;
        throw new AppError(err?.code ?? "INTERNAL_SERVER_ERROR", err?.message ?? "Content service request failed", response.status, err?.details);
    }
    return payload;
}
export const contentClient = {
    presignUpload: (ownerId, body, meta) => callContent("POST", "/internal/media/presign", meta, { ownerId, ...body }),
    completeUpload: (ownerId, mediaId, meta) => callContent("POST", `/internal/media/${mediaId}/complete`, meta, { ownerId }),
    getMedia: (mediaId, meta, ownerId) => {
        const qs = ownerId ? `?ownerId=${encodeURIComponent(ownerId)}` : "";
        return callContent("GET", `/internal/media/${mediaId}${qs}`, meta);
    },
    createPost: (authorId, body, meta) => callContent("POST", "/internal/posts", meta, {
        authorId,
        ...body,
    }),
    getPost: (postId, meta, viewerId) => {
        const qs = viewerId ? `?viewerId=${encodeURIComponent(viewerId)}` : "";
        return callContent("GET", `/internal/posts/${postId}${qs}`, meta);
    },
    deletePost: (authorId, postId, meta) => callContent("DELETE", `/internal/posts/${postId}`, meta, {
        authorId,
    }),
    listUserPosts: (authorId, params, meta) => {
        const qs = new URLSearchParams({ limit: String(params.limit) });
        if (params.kind)
            qs.set("kind", params.kind);
        if (params.cursor)
            qs.set("cursor", params.cursor);
        if (params.viewerId)
            qs.set("viewerId", params.viewerId);
        return callContent("GET", `/internal/users/${authorId}/posts?${qs.toString()}`, meta);
    },
    listHashtagPosts: (tag, params, meta) => {
        const qs = new URLSearchParams({ limit: String(params.limit) });
        if (params.cursor)
            qs.set("cursor", params.cursor);
        if (params.viewerId)
            qs.set("viewerId", params.viewerId);
        return callContent("GET", `/internal/hashtags/${encodeURIComponent(tag)}/posts?${qs.toString()}`, meta);
    },
    listSavedPosts: (viewerId, params, meta) => {
        const qs = new URLSearchParams({ limit: String(params.limit) });
        if (params.cursor)
            qs.set("cursor", params.cursor);
        return callContent("GET", `/internal/bookmarks/${viewerId}?${qs.toString()}`, meta);
    },
    likePost: (userId, postId, meta) => callContent("POST", `/internal/posts/${postId}/like`, meta, { userId }),
    unlikePost: (userId, postId, meta) => callContent("DELETE", `/internal/posts/${postId}/like`, meta, { userId }),
    bookmarkPost: (userId, postId, meta) => callContent("POST", `/internal/posts/${postId}/bookmark`, meta, { userId }),
    unbookmarkPost: (userId, postId, meta) => callContent("DELETE", `/internal/posts/${postId}/bookmark`, meta, { userId }),
    createComment: (authorId, postId, body, meta) => callContent("POST", `/internal/posts/${postId}/comments`, meta, {
        authorId,
        ...body,
    }),
    listComments: (postId, params, meta) => {
        const qs = new URLSearchParams({ limit: String(params.limit) });
        if (params.parentCommentId)
            qs.set("parentCommentId", params.parentCommentId);
        if (params.cursor)
            qs.set("cursor", params.cursor);
        return callContent("GET", `/internal/posts/${postId}/comments?${qs.toString()}`, meta);
    },
    deleteComment: (actorId, commentId, meta) => callContent("DELETE", `/internal/comments/${commentId}`, meta, {
        actorId,
    }),
    createStory: (authorId, body, meta) => callContent("POST", "/internal/stories", meta, {
        authorId,
        ...body,
    }),
    getActiveStoriesByAuthors: (authorIds, meta, viewerId) => callContent("POST", "/internal/stories/active-by-authors", meta, { authorIds, viewerId }),
    getStoryMeta: (storyId, meta) => callContent("GET", `/internal/stories/${storyId}/meta`, meta),
    recordStoryView: (storyId, viewerId, meta) => callContent("POST", `/internal/stories/${storyId}/view`, meta, { viewerId }),
    listStoryViewers: (storyId, ownerId, params, meta) => {
        const qs = new URLSearchParams({
            ownerId,
            limit: String(params.limit),
        });
        if (params.cursor)
            qs.set("cursor", params.cursor);
        return callContent("GET", `/internal/stories/${storyId}/viewers?${qs.toString()}`, meta);
    },
    deleteStory: (ownerId, storyId, meta) => callContent("DELETE", `/internal/stories/${storyId}`, meta, {
        ownerId,
    }),
    getPostsBatch: async (postIds, meta, viewerId) => {
        if (postIds.length === 0)
            return [];
        const res = await callContent("POST", "/internal/posts/batch", meta, { postIds, viewerId });
        return res.items;
    },
};
//# sourceMappingURL=content-client.js.map