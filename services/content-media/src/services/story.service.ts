import { and, asc, desc, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import type {
  CreateStoryRequest,
  PaginatedRawStoryViewersResponse,
  PostMediaItem,
  RawStory,
} from "@insta/contracts";
import { Errors } from "@insta/shared-errors";
import { db } from "../db/index.js";
import { mediaAssets, stories, storyViews } from "../db/schema.js";
import { decodeCursor, encodeCursor } from "../lib/cursor.js";
import { publishContentEvent } from "../lib/events.js";

const STORY_TTL_MS = 24 * 60 * 60 * 1000;

export async function createStory(
  authorId: string,
  input: CreateStoryRequest
): Promise<RawStory> {
  const [asset] = await db
    .select()
    .from(mediaAssets)
    .where(
      and(eq(mediaAssets.id, input.mediaId), eq(mediaAssets.ownerId, authorId))
    )
    .limit(1);

  if (!asset) throw Errors.notFound("Media asset");
  if (asset.status !== "ready") {
    throw Errors.conflict(`Media asset is currently ${asset.status}`);
  }
  if (asset.purpose !== "story") {
    throw Errors.badRequest("Media asset must be uploaded with purpose 'story'");
  }

  const expiresAt = new Date(Date.now() + STORY_TTL_MS);

  const [created] = await db
    .insert(stories)
    .values({
      authorId,
      mediaId: asset.id,
      caption: input.caption ?? null,
      expiresAt,
    })
    .returning();

  if (!created) throw Errors.badRequest("Could not create story");

  await publishContentEvent("story.created", {
    storyId: created.id,
    authorId,
    expiresAt: created.expiresAt.toISOString(),
  });

  return {
    id: created.id,
    authorId: created.authorId,
    caption: created.caption,
    media: {
      id: asset.id,
      kind: asset.kind as PostMediaItem["kind"],
      width: asset.width,
      height: asset.height,
      durationMs: asset.durationMs,
      blurhash: asset.blurhash,
      variants: asset.variants ?? {},
      position: 0,
    },
    viewsCount: created.viewsCount,
    viewerHasViewed: false,
    expiresAt: created.expiresAt.toISOString(),
    createdAt: created.createdAt.toISOString(),
  };
}

export async function getActiveStoriesByAuthors(
  authorIds: string[],
  viewerId?: string
): Promise<RawStory[]> {
  const uniqueAuthors = [...new Set(authorIds)];
  if (uniqueAuthors.length === 0) return [];

  const now = new Date();
  const rows = await db
    .select({
      story: stories,
      media: mediaAssets,
    })
    .from(stories)
    .innerJoin(mediaAssets, eq(mediaAssets.id, stories.mediaId))
    .where(
      and(
        inArray(stories.authorId, uniqueAuthors),
        gt(stories.expiresAt, now)
      )
    )
    .orderBy(asc(stories.createdAt));

  if (rows.length === 0) return [];

  const viewedSet = new Set<string>();
  if (viewerId) {
    const storyIds = rows.map((r) => r.story.id);
    const views = await db
      .select({ storyId: storyViews.storyId })
      .from(storyViews)
      .where(
        and(
          eq(storyViews.viewerId, viewerId),
          inArray(storyViews.storyId, storyIds)
        )
      );
    for (const v of views) viewedSet.add(v.storyId);
  }

  return rows.map(({ story, media }) => ({
    id: story.id,
    authorId: story.authorId,
    caption: story.caption,
    media: {
      id: media.id,
      kind: media.kind as PostMediaItem["kind"],
      width: media.width,
      height: media.height,
      durationMs: media.durationMs,
      blurhash: media.blurhash,
      variants: media.variants ?? {},
      position: 0,
    },
    viewsCount: story.viewsCount,
    viewerHasViewed: viewedSet.has(story.id),
    expiresAt: story.expiresAt.toISOString(),
    createdAt: story.createdAt.toISOString(),
  }));
}

export async function getStoryAuthor(storyId: string): Promise<{
  authorId: string;
  expired: boolean;
}> {
  const [story] = await db
    .select({ authorId: stories.authorId, expiresAt: stories.expiresAt })
    .from(stories)
    .where(eq(stories.id, storyId))
    .limit(1);

  if (!story) throw Errors.notFound("Story");
  return {
    authorId: story.authorId,
    expired: story.expiresAt <= new Date(),
  };
}

export async function recordStoryView(
  storyId: string,
  viewerId: string
): Promise<{ viewsCount: number }> {
  const [story] = await db
    .select({
      id: stories.id,
      authorId: stories.authorId,
      expiresAt: stories.expiresAt,
      viewsCount: stories.viewsCount,
    })
    .from(stories)
    .where(eq(stories.id, storyId))
    .limit(1);

  if (!story || story.expiresAt <= new Date()) {
    throw Errors.notFound("Story");
  }

  // Self-views do not increment view count
  if (story.authorId === viewerId) {
    return { viewsCount: story.viewsCount };
  }

  const viewsCount = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(storyViews)
      .values({ storyId, viewerId })
      .onConflictDoNothing()
      .returning({ storyId: storyViews.storyId });

    if (inserted.length === 0) return story.viewsCount;

    const [updated] = await tx
      .update(stories)
      .set({ viewsCount: sql`${stories.viewsCount} + 1` })
      .where(eq(stories.id, storyId))
      .returning({ viewsCount: stories.viewsCount });

    return updated?.viewsCount ?? story.viewsCount + 1;
  });

  return { viewsCount };
}

export async function listStoryViewers(params: {
  storyId: string;
  ownerId: string;
  limit: number;
  cursor?: string;
}): Promise<PaginatedRawStoryViewersResponse> {
  const [story] = await db
    .select({ id: stories.id, authorId: stories.authorId })
    .from(stories)
    .where(eq(stories.id, params.storyId))
    .limit(1);

  if (!story) throw Errors.notFound("Story");
  if (story.authorId !== params.ownerId) {
    throw Errors.forbidden("Only the story author can view the viewers list");
  }

  const parsed = params.cursor ? decodeCursor(params.cursor) : null;
  const conditions = [eq(storyViews.storyId, params.storyId)];
  if (parsed) {
    conditions.push(
      or(
        lt(storyViews.viewedAt, parsed.createdAt),
        and(
          eq(storyViews.viewedAt, parsed.createdAt),
          lt(storyViews.viewerId, parsed.id)
        )
      )!
    );
  }

  const rows = await db
    .select()
    .from(storyViews)
    .where(and(...conditions))
    .orderBy(desc(storyViews.viewedAt), desc(storyViews.viewerId))
    .limit(params.limit + 1);

  const hasMore = rows.length > params.limit;
  const page = hasMore ? rows.slice(0, params.limit) : rows;
  const last = page[page.length - 1];

  return {
    items: page.map((r) => ({
      viewerId: r.viewerId,
      viewedAt: r.viewedAt.toISOString(),
    })),
    pageInfo: {
      hasMore,
      nextCursor:
        hasMore && last ? encodeCursor(last.viewedAt, last.viewerId) : null,
    },
  };
}

export async function deleteStory(
  ownerId: string,
  storyId: string
): Promise<void> {
  const [story] = await db
    .select({ id: stories.id, authorId: stories.authorId })
    .from(stories)
    .where(eq(stories.id, storyId))
    .limit(1);

  if (!story) throw Errors.notFound("Story");
  if (story.authorId !== ownerId) {
    throw Errors.forbidden("You can only delete your own stories");
  }

  await db.delete(stories).where(eq(stories.id, storyId));
}