import type { FeedIdsResponse } from "@insta/contracts";
import { Errors } from "@insta/shared-errors";
import { downstream } from "../lib/clients.js";
import { redis } from "../lib/redis.js";

const MAX_TIMELINE_ITEMS = 500;
const TIMELINE_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

const feedKey = (userId: string) => `feed:home:${userId}`;
const hydratedKey = (userId: string) => `feed:hydrated:${userId}`;

interface FeedEntry {
  postId: string;
  score: number;
}

function encodeFeedCursor(score: number, postId: string): string {
  return Buffer.from(JSON.stringify({ s: score, i: postId })).toString(
    "base64url"
  );
}

function decodeFeedCursor(raw: string): { score: number; postId: string } {
  try {
    const parsed = JSON.parse(
      Buffer.from(raw, "base64url").toString("utf8")
    ) as { s?: unknown; i?: unknown };
    if (
      typeof parsed.s !== "number" ||
      !Number.isFinite(parsed.s) ||
      typeof parsed.i !== "string"
    ) {
      throw new Error("Invalid feed cursor");
    }
    return { score: parsed.s, postId: parsed.i };
  } catch {
    throw Errors.badRequest("Invalid feed cursor");
  }
}

export async function fanoutPostCreated(params: {
  postId: string;
  authorId: string;
  createdAt: string;
}): Promise<void> {
  const score = Date.parse(params.createdAt);
  if (!Number.isFinite(score)) return;

  const { isCelebrity, followerIds } = await downstream.getFollowerIds(
    params.authorId
  );

  // Author always sees their own post immediately; non-celebrities fan-out-on-write
  const recipients = isCelebrity
    ? [params.authorId]
    : [params.authorId, ...followerIds];

  const chunkSize = 250;
  for (let i = 0; i < recipients.length; i += chunkSize) {
    const batch = recipients.slice(i, i + chunkSize);
    const pipeline = redis.pipeline();

    for (const userId of batch) {
      const key = feedKey(userId);
      pipeline.zadd(key, score, params.postId);
      pipeline.zremrangebyrank(key, 0, -(MAX_TIMELINE_ITEMS + 1));
      pipeline.expire(key, TIMELINE_TTL_SECONDS);
    }

    await pipeline.exec();
  }
}

export async function fanoutPostDeleted(params: {
  postId: string;
  authorId: string;
}): Promise<void> {
  const { isCelebrity, followerIds } = await downstream.getFollowerIds(
    params.authorId
  );
  const recipients = isCelebrity
    ? [params.authorId]
    : [params.authorId, ...followerIds];

  const chunkSize = 250;
  for (let i = 0; i < recipients.length; i += chunkSize) {
    const batch = recipients.slice(i, i + chunkSize);
    const pipeline = redis.pipeline();
    for (const userId of batch) {
      pipeline.zrem(feedKey(userId), params.postId);
    }
    await pipeline.exec();
  }
}

export async function syncFollowInFeed(
  viewerId: string,
  targetId: string,
  action: "follow" | "unfollow",
  requestId?: string
): Promise<void> {
  if (action === "unfollow") {
    // Clean invalidation: next Home Feed read rebuilds accurately without targetId
    await redis.del(feedKey(viewerId), hydratedKey(viewerId));
    return;
  }

  const isHydrated = await redis.exists(hydratedKey(viewerId));
  if (!isHydrated) return;

  const { items } = await downstream.getPostRefsByAuthors(
    [targetId],
    20,
    requestId
  );
  if (items.length === 0) return;

  const key = feedKey(viewerId);
  const pipeline = redis.pipeline();
  for (const item of items) {
    const score = Date.parse(item.createdAt);
    if (Number.isFinite(score)) {
      pipeline.zadd(key, score, item.id);
    }
  }
  pipeline.zremrangebyrank(key, 0, -(MAX_TIMELINE_ITEMS + 1));
  pipeline.expire(key, TIMELINE_TTL_SECONDS);
  await pipeline.exec();
}

async function ensureTimelineHydrated(
  viewerId: string,
  regularFollowingIds: string[],
  requestId?: string
): Promise<void> {
  const alreadyHydrated = await redis.exists(hydratedKey(viewerId));
  if (alreadyHydrated) return;

  const authors = [viewerId, ...regularFollowingIds.slice(0, 499)];
  const { items } = await downstream.getPostRefsByAuthors(
    authors,
    200,
    requestId
  );

  const key = feedKey(viewerId);
  const pipeline = redis.pipeline();
  for (const item of items) {
    const score = Date.parse(item.createdAt);
    if (Number.isFinite(score)) {
      pipeline.zadd(key, score, item.id);
    }
  }
  pipeline.zremrangebyrank(key, 0, -(MAX_TIMELINE_ITEMS + 1));
  pipeline.expire(key, TIMELINE_TTL_SECONDS);
  pipeline.set(hydratedKey(viewerId), "1", "EX", TIMELINE_TTL_SECONDS);
  await pipeline.exec();
}

export async function getHomeFeedIds(params: {
  viewerId: string;
  limit: number;
  cursor?: string;
  requestId?: string;
}): Promise<FeedIdsResponse> {
  const { followingIds, celebrityFollowingIds } =
    await downstream.getFollowingPartition(params.viewerId, params.requestId);

  await ensureTimelineHydrated(params.viewerId, followingIds, params.requestId);

  const parsedCursor = params.cursor ? decodeFeedCursor(params.cursor) : null;
  const maxScore = parsedCursor ? String(parsedCursor.score) : "+inf";

  // Pull fan-out-on-write entries from Redis Sorted Set
  const rawZset = await redis.zrevrangebyscore(
    feedKey(params.viewerId),
    maxScore,
    "-inf",
    "WITHSCORES",
    "LIMIT",
    0,
    params.limit + 25
  );

  const merged = new Map<string, number>();
  for (let i = 0; i < rawZset.length; i += 2) {
    const postId = rawZset[i];
    const scoreStr = rawZset[i + 1];
    if (!postId || !scoreStr) continue;
    const score = Number(scoreStr);
    if (Number.isFinite(score)) merged.set(postId, score);
  }

  // Hybrid fan-out-on-read: merge recent posts from high-follower accounts
  if (celebrityFollowingIds.length > 0) {
    const celebPosts = await downstream.getPostRefsByAuthors(
      celebrityFollowingIds.slice(0, 100),
      params.limit + 25,
      params.requestId
    );
    for (const item of celebPosts.items) {
      const score = Date.parse(item.createdAt);
      if (Number.isFinite(score)) {
        merged.set(item.id, score);
      }
    }
  }

  let entries: FeedEntry[] = [...merged.entries()].map(([postId, score]) => ({
    postId,
    score,
  }));

  if (parsedCursor) {
    entries = entries.filter(
      (e) =>
        e.score < parsedCursor.score ||
        (e.score === parsedCursor.score && e.postId < parsedCursor.postId)
    );
  }

  entries.sort((a, b) =>
    b.score !== a.score ? b.score - a.score : b.postId.localeCompare(a.postId)
  );

  const hasMore = entries.length > params.limit;
  const page = hasMore ? entries.slice(0, params.limit) : entries;
  const last = page[page.length - 1];

  return {
    postIds: page.map((e) => e.postId),
    pageInfo: {
      hasMore,
      nextCursor:
        hasMore && last ? encodeFeedCursor(last.score, last.postId) : null,
    },
  };
}