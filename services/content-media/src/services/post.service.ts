import { and, asc, desc, eq, ilike, inArray, lt, or, sql } from "drizzle-orm";
import type {
  CreatePostRequest,
  HashtagSearchItem,
  PaginatedRawPostsResponse,
  PostKind,
  PostMediaItem,
  RawPost,
  ToggleBookmarkResponse,
  ToggleReactionResponse,
} from "@insta/contracts";
import { Errors } from "@insta/shared-errors";
import { db } from "../db/index.js";
import {
  hashtags,
  mediaAssets,
  postBookmarks,
  postHashtags,
  postLikes,
  postMedia,
  posts,
  type PostRow,
} from "../db/schema.js";
import { decodeCursor, encodeCursor } from "../lib/cursor.js";
import { publishContentEvent } from "../lib/events.js";

function extractHashtags(caption: string): string[] {
  const matches = caption.matchAll(/#([a-z0-9_]{1,50})/gi);
  const unique = new Set<string>();
  for (const match of matches) {
    const tag = match[1]?.toLowerCase();
    if (tag) unique.add(tag);
    if (unique.size >= 30) break;
  }
  return [...unique];
}

async function assembleRawPosts(
  postRows: PostRow[],
  viewerId?: string
): Promise<RawPost[]> {
  if (postRows.length === 0) return [];
  const postIds = postRows.map((p) => p.id);

  const [mediaRows, tagRows, likeRows, bookmarkRows] = await Promise.all([
    db
      .select({
        postId: postMedia.postId,
        position: postMedia.position,
        id: mediaAssets.id,
        kind: mediaAssets.kind,
        width: mediaAssets.width,
        height: mediaAssets.height,
        durationMs: mediaAssets.durationMs,
        blurhash: mediaAssets.blurhash,
        variants: mediaAssets.variants,
      })
      .from(postMedia)
      .innerJoin(mediaAssets, eq(mediaAssets.id, postMedia.mediaId))
      .where(inArray(postMedia.postId, postIds))
      .orderBy(asc(postMedia.position)),

    db
      .select({
        postId: postHashtags.postId,
        tag: hashtags.tag,
      })
      .from(postHashtags)
      .innerJoin(hashtags, eq(hashtags.id, postHashtags.hashtagId))
      .where(inArray(postHashtags.postId, postIds)),

    viewerId
      ? db
          .select({ postId: postLikes.postId })
          .from(postLikes)
          .where(
            and(
              eq(postLikes.userId, viewerId),
              inArray(postLikes.postId, postIds)
            )
          )
      : Promise.resolve([]),

    viewerId
      ? db
          .select({ postId: postBookmarks.postId })
          .from(postBookmarks)
          .where(
            and(
              eq(postBookmarks.userId, viewerId),
              inArray(postBookmarks.postId, postIds)
            )
          )
      : Promise.resolve([]),
  ]);

  const mediaByPost = new Map<string, PostMediaItem[]>();
  for (const m of mediaRows) {
    const list = mediaByPost.get(m.postId) ?? [];
    list.push({
      id: m.id,
      kind: m.kind as PostMediaItem["kind"],
      width: m.width,
      height: m.height,
      durationMs: m.durationMs,
      blurhash: m.blurhash,
      variants: m.variants ?? {},
      position: m.position,
    });
    mediaByPost.set(m.postId, list);
  }

  const tagsByPost = new Map<string, string[]>();
  for (const t of tagRows) {
    const list = tagsByPost.get(t.postId) ?? [];
    list.push(t.tag);
    tagsByPost.set(t.postId, list);
  }

  const likedSet = new Set(likeRows.map((l) => l.postId));
  const savedSet = new Set(bookmarkRows.map((b) => b.postId));

  return postRows.map((p) => ({
    id: p.id,
    authorId: p.authorId,
    kind: p.kind as PostKind,
    caption: p.caption,
    locationName: p.locationName,
    commentsDisabled: p.commentsDisabled,
    likesCount: p.likesCount,
    commentsCount: p.commentsCount,
    media: mediaByPost.get(p.id) ?? [],
    hashtags: tagsByPost.get(p.id) ?? [],
    viewerHasLiked: likedSet.has(p.id),
    viewerHasSaved: savedSet.has(p.id),
    createdAt: p.createdAt.toISOString(),
  }));
}

export async function createPost(
  authorId: string,
  input: CreatePostRequest
): Promise<RawPost> {
  const uniqueMediaIds = [...new Set(input.mediaIds)];
  if (uniqueMediaIds.length !== input.mediaIds.length) {
    throw Errors.badRequest("Duplicate mediaIds are not allowed in a post");
  }

  if (input.kind === "reel" && uniqueMediaIds.length !== 1) {
    throw Errors.badRequest("A Reel must contain exactly one video asset");
  }

  const assets = await db
    .select()
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.ownerId, authorId),
        inArray(mediaAssets.id, uniqueMediaIds)
      )
    );

  if (assets.length !== uniqueMediaIds.length) {
    throw Errors.badRequest("One or more media assets were not found");
  }

  for (const asset of assets) {
    if (asset.status !== "ready") {
      throw Errors.conflict(
        `Media asset ${asset.id} is ${asset.status}; wait until ready before publishing`
      );
    }
    if (asset.purpose === "avatar" || asset.purpose === "story") {
      throw Errors.badRequest(
        `Media asset ${asset.id} has purpose '${asset.purpose}' and cannot be used in a post`
      );
    }
    if (input.kind === "reel" && asset.kind !== "video") {
      throw Errors.badRequest("Reels require a video media asset");
    }
  }

  const tags = extractHashtags(input.caption);

  const created = await db.transaction(async (tx) => {
    const [post] = await tx
      .insert(posts)
      .values({
        authorId,
        kind: input.kind,
        caption: input.caption,
        locationName: input.locationName ?? null,
        commentsDisabled: input.commentsDisabled,
      })
      .returning();

    if (!post) throw Errors.badRequest("Could not create post");

    await tx.insert(postMedia).values(
      input.mediaIds.map((mediaId, index) => ({
        postId: post.id,
        mediaId,
        position: index,
      }))
    );

    if (tags.length > 0) {
      const tagIds: string[] = [];
      for (const tag of tags) {
        const [row] = await tx
          .insert(hashtags)
          .values({ tag, postsCount: 1 })
          .onConflictDoUpdate({
            target: hashtags.tag,
            set: { postsCount: sql`${hashtags.postsCount} + 1` },
          })
          .returning({ id: hashtags.id });

        if (row) tagIds.push(row.id);
      }

      if (tagIds.length > 0) {
        await tx
          .insert(postHashtags)
          .values(tagIds.map((hashtagId) => ({ postId: post.id, hashtagId })))
          .onConflictDoNothing();
      }
    }

    return post;
  });

  await publishContentEvent("post.created", {
    postId: created.id,
    authorId: created.authorId,
    kind: created.kind,
    hashtags: tags,
    createdAt: created.createdAt.toISOString(),
  });

  const [assembled] = await assembleRawPosts([created], authorId);
  if (!assembled) throw Errors.notFound("Post");
  return assembled;
}

export async function getPostById(
  postId: string,
  viewerId?: string
): Promise<RawPost> {
  const [post] = await db
    .select()
    .from(posts)
    .where(eq(posts.id, postId))
    .limit(1);

  if (!post) throw Errors.notFound("Post");

  const [assembled] = await assembleRawPosts([post], viewerId);
  if (!assembled) throw Errors.notFound("Post");
  return assembled;
}

export async function getPostsByIds(
  postIds: string[],
  viewerId?: string
): Promise<RawPost[]> {
  const uniqueIds = [...new Set(postIds)];
  if (uniqueIds.length === 0) return [];

  const rows = await db
    .select()
    .from(posts)
    .where(inArray(posts.id, uniqueIds));

  const assembled = await assembleRawPosts(rows, viewerId);
  const byId = new Map(assembled.map((p) => [p.id, p]));
  return postIds
    .map((id) => byId.get(id))
    .filter((p): p is RawPost => p !== undefined);
}

export async function deletePost(
  authorId: string,
  postId: string
): Promise<void> {
  const [existing] = await db
    .select({ id: posts.id, authorId: posts.authorId })
    .from(posts)
    .where(eq(posts.id, postId))
    .limit(1);

  if (!existing) throw Errors.notFound("Post");
  if (existing.authorId !== authorId) {
    throw Errors.forbidden("You can only delete your own posts");
  }

  await db.transaction(async (tx) => {
    const linkedTags = await tx
      .select({ hashtagId: postHashtags.hashtagId })
      .from(postHashtags)
      .where(eq(postHashtags.postId, postId));

    if (linkedTags.length > 0) {
      await tx
        .update(hashtags)
        .set({ postsCount: sql`GREATEST(0, ${hashtags.postsCount} - 1)` })
        .where(
          inArray(
            hashtags.id,
            linkedTags.map((t) => t.hashtagId)
          )
        );
    }

    await tx.delete(posts).where(eq(posts.id, postId));
  });

  await publishContentEvent("post.deleted", { postId, authorId });
}

export async function listUserPosts(params: {
  authorId: string;
  kind?: PostKind;
  limit: number;
  cursor?: string;
  viewerId?: string;
}): Promise<PaginatedRawPostsResponse> {
  const parsed = params.cursor ? decodeCursor(params.cursor) : null;
  const conditions = [eq(posts.authorId, params.authorId)];

  if (params.kind) {
    conditions.push(eq(posts.kind, params.kind));
  }
  if (parsed) {
    conditions.push(
      or(
        lt(posts.createdAt, parsed.createdAt),
        and(eq(posts.createdAt, parsed.createdAt), lt(posts.id, parsed.id))
      )!
    );
  }

  const rows = await db
    .select()
    .from(posts)
    .where(and(...conditions))
    .orderBy(desc(posts.createdAt), desc(posts.id))
    .limit(params.limit + 1);

  const hasMore = rows.length > params.limit;
  const page = hasMore ? rows.slice(0, params.limit) : rows;
  const last = page[page.length - 1];

  return {
    items: await assembleRawPosts(page, params.viewerId),
    pageInfo: {
      hasMore,
      nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
    },
  };
}

export async function listPostsByHashtag(params: {
  tag: string;
  limit: number;
  cursor?: string;
  viewerId?: string;
}): Promise<PaginatedRawPostsResponse> {
  const normalized = params.tag.toLowerCase().replace(/^#/, "");
  const [hashtag] = await db
    .select({ id: hashtags.id })
    .from(hashtags)
    .where(eq(hashtags.tag, normalized))
    .limit(1);

  if (!hashtag) {
    return { items: [], pageInfo: { hasMore: false, nextCursor: null } };
  }

  const parsed = params.cursor ? decodeCursor(params.cursor) : null;
  const conditions = [eq(postHashtags.hashtagId, hashtag.id)];
  if (parsed) {
    conditions.push(
      or(
        lt(posts.createdAt, parsed.createdAt),
        and(eq(posts.createdAt, parsed.createdAt), lt(posts.id, parsed.id))
      )!
    );
  }

  const rows = await db
    .select({ post: posts })
    .from(postHashtags)
    .innerJoin(posts, eq(posts.id, postHashtags.postId))
    .where(and(...conditions))
    .orderBy(desc(posts.createdAt), desc(posts.id))
    .limit(params.limit + 1);

  const hasMore = rows.length > params.limit;
  const page = (hasMore ? rows.slice(0, params.limit) : rows).map(
    (r) => r.post
  );
  const last = page[page.length - 1];

  return {
    items: await assembleRawPosts(page, params.viewerId),
    pageInfo: {
      hasMore,
      nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
    },
  };
}

export async function listSavedPosts(params: {
  viewerId: string;
  limit: number;
  cursor?: string;
}): Promise<PaginatedRawPostsResponse> {
  const parsed = params.cursor ? decodeCursor(params.cursor) : null;
  const conditions = [eq(postBookmarks.userId, params.viewerId)];
  if (parsed) {
    conditions.push(
      or(
        lt(postBookmarks.createdAt, parsed.createdAt),
        and(
          eq(postBookmarks.createdAt, parsed.createdAt),
          lt(postBookmarks.postId, parsed.id)
        )
      )!
    );
  }

  const rows = await db
    .select({ savedAt: postBookmarks.createdAt, post: posts })
    .from(postBookmarks)
    .innerJoin(posts, eq(posts.id, postBookmarks.postId))
    .where(and(...conditions))
    .orderBy(desc(postBookmarks.createdAt), desc(postBookmarks.postId))
    .limit(params.limit + 1);

  const hasMore = rows.length > params.limit;
  const page = hasMore ? rows.slice(0, params.limit) : rows;
  const last = page[page.length - 1];

  return {
    items: await assembleRawPosts(
      page.map((r) => r.post),
      params.viewerId
    ),
    pageInfo: {
      hasMore,
      nextCursor:
        hasMore && last ? encodeCursor(last.savedAt, last.post.id) : null,
    },
  };
}

export async function likePost(
  userId: string,
  postId: string
): Promise<ToggleReactionResponse> {
  const [post] = await db
    .select({
      id: posts.id,
      authorId: posts.authorId,
      likesCount: posts.likesCount,
    })
    .from(posts)
    .where(eq(posts.id, postId))
    .limit(1);

  if (!post) throw Errors.notFound("Post");

  const result = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(postLikes)
      .values({ userId, postId })
      .onConflictDoNothing()
      .returning({ postId: postLikes.postId });

    if (inserted.length === 0) {
      return { newlyLiked: false, count: post.likesCount };
    }

    const [updated] = await tx
      .update(posts)
      .set({ likesCount: sql`${posts.likesCount} + 1` })
      .where(eq(posts.id, postId))
      .returning({ likesCount: posts.likesCount });

    return {
      newlyLiked: true,
      count: updated?.likesCount ?? post.likesCount + 1,
    };
  });

  if (result.newlyLiked && post.authorId !== userId) {
    await publishContentEvent("post.liked", {
      postId,
      postAuthorId: post.authorId,
      actorId: userId,
    });
  }

  return { active: true, count: result.count };
}

export async function unlikePost(
  userId: string,
  postId: string
): Promise<ToggleReactionResponse> {
  const [post] = await db
    .select({ id: posts.id, likesCount: posts.likesCount })
    .from(posts)
    .where(eq(posts.id, postId))
    .limit(1);

  if (!post) throw Errors.notFound("Post");

  const count = await db.transaction(async (tx) => {
    const deleted = await tx
      .delete(postLikes)
      .where(and(eq(postLikes.userId, userId), eq(postLikes.postId, postId)))
      .returning({ postId: postLikes.postId });

    if (deleted.length === 0) return post.likesCount;

    const [updated] = await tx
      .update(posts)
      .set({ likesCount: sql`GREATEST(0, ${posts.likesCount} - 1)` })
      .where(eq(posts.id, postId))
      .returning({ likesCount: posts.likesCount });

    return updated?.likesCount ?? Math.max(0, post.likesCount - 1);
  });

  return { active: false, count };
}

export async function bookmarkPost(
  userId: string,
  postId: string
): Promise<ToggleBookmarkResponse> {
  const [post] = await db
    .select({ id: posts.id })
    .from(posts)
    .where(eq(posts.id, postId))
    .limit(1);

  if (!post) throw Errors.notFound("Post");

  await db
    .insert(postBookmarks)
    .values({ userId, postId })
    .onConflictDoNothing();

  return { saved: true };
}

export async function unbookmarkPost(
  userId: string,
  postId: string
): Promise<ToggleBookmarkResponse> {
  await db
    .delete(postBookmarks)
    .where(
      and(eq(postBookmarks.userId, userId), eq(postBookmarks.postId, postId))
    );

  return { saved: false };
}

export async function getRecentPostRefsByAuthors(
  authorIds: string[],
  limit: number
): Promise<Array<{ id: string; authorId: string; createdAt: string }>> {
  const uniqueIds = [...new Set(authorIds)];
  if (uniqueIds.length === 0) return [];

  const rows = await db
    .select({
      id: posts.id,
      authorId: posts.authorId,
      createdAt: posts.createdAt,
    })
    .from(posts)
    .where(inArray(posts.authorId, uniqueIds))
    .orderBy(desc(posts.createdAt), desc(posts.id))
    .limit(limit);

  return rows.map((r) => ({
    id: r.id,
    authorId: r.authorId,
    createdAt: r.createdAt.toISOString(),
  }));
}

function encodeScoreCursor(score: string, id: string): string {
  return Buffer.from(JSON.stringify({ s: score, i: id })).toString("base64url");
}

function decodeScoreCursor(raw: string): { score: string; id: string } {
  try {
    const parsed = JSON.parse(
      Buffer.from(raw, "base64url").toString("utf8")
    ) as { s?: unknown; i?: unknown };
    if (
      typeof parsed.s !== "string" ||
      !/^-?\d+$/.test(parsed.s) ||
      typeof parsed.i !== "string"
    ) {
      throw new Error("Invalid score cursor");
    }
    return { score: parsed.s, id: parsed.i };
  } catch {
    throw Errors.badRequest("Invalid explore pagination cursor");
  }
}

export async function listExplorePosts(params: {
  kind?: PostKind;
  limit: number;
  cursor?: string;
  viewerId?: string;
}): Promise<PaginatedRawPostsResponse> {
  const parsed = params.cursor ? decodeScoreCursor(params.cursor) : null;

  // Time-invariant engagement + recency score (integer milliseconds scale)
  const scoreExpr = sql<string>`FLOOR((LN(GREATEST(1, (${posts.likesCount} * 2 + ${posts.commentsCount} * 3 + 1)::double precision)) * 45000.0 + EXTRACT(EPOCH FROM ${posts.createdAt})) * 1000)::bigint`;

  const conditions = [];
  if (params.kind) {
    conditions.push(eq(posts.kind, params.kind));
  }
  if (parsed) {
    conditions.push(
      or(
        sql`${scoreExpr} < ${parsed.score}::bigint`,
        and(
          sql`${scoreExpr} = ${parsed.score}::bigint`,
          lt(posts.id, parsed.id)
        )
      )!
    );
  }

  const rows = await db
    .select({
      post: posts,
      score: scoreExpr,
    })
    .from(posts)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(scoreExpr), desc(posts.id))
    .limit(params.limit + 1);

  const hasMore = rows.length > params.limit;
  const page = hasMore ? rows.slice(0, params.limit) : rows;
  const last = page[page.length - 1];

  return {
    items: await assembleRawPosts(
      page.map((r) => r.post),
      params.viewerId
    ),
    pageInfo: {
      hasMore,
      nextCursor:
        hasMore && last ? encodeScoreCursor(String(last.score), last.post.id) : null,
    },
  };
}

export async function searchHashtags(
  rawQuery: string,
  limit: number
): Promise<HashtagSearchItem[]> {
  const q = rawQuery.trim().replace(/^#/, "").toLowerCase();
  if (!q) return [];

  const escaped = q.replace(/[%_\\]/g, "\\$&");
  const simExpr = sql<number>`similarity(${hashtags.tag}, ${q})`;

  return db
    .select({
      id: hashtags.id,
      tag: hashtags.tag,
      postsCount: hashtags.postsCount,
    })
    .from(hashtags)
    .where(
      or(
        ilike(hashtags.tag, `${escaped}%`),
        ilike(hashtags.tag, `%${escaped}%`),
        sql`similarity(${hashtags.tag}, ${q}) > 0.2`
      )
    )
    .orderBy(desc(simExpr), desc(hashtags.postsCount))
    .limit(limit);
}