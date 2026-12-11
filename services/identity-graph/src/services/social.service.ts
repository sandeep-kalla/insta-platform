import { and, desc, eq, ilike, lt, notInArray, or, sql } from "drizzle-orm";
import type {
  FollowActionResponse,
  PaginatedFollowRequestsResponse,
  PaginatedUsersResponse,
  ProfileView,
  Relationship,
  UserSummary,
} from "@insta/contracts";
import { Errors } from "@insta/shared-errors";
import { db } from "../db/index.js";
import {
  blocks,
  followRequests,
  follows,
  users,
  type UserRow,
} from "../db/schema.js";
import { decodeCursor, encodeCursor } from "../lib/cursor.js";
import { toPublicProfile } from "./user.service.js";
import { publishIdentityEvent } from "../lib/events.js";

function toUserSummary(row: {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
  isPrivate: boolean;
}): UserSummary {
  return {
    id: row.id,
    handle: row.handle,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    isVerified: row.isVerified,
    isPrivate: row.isPrivate,
  };
}

async function hasBlockBetween(userA: string, userB: string): Promise<boolean> {
  const [row] = await db
    .select({ blockerId: blocks.blockerId })
    .from(blocks)
    .where(
      or(
        and(eq(blocks.blockerId, userA), eq(blocks.blockedId, userB)),
        and(eq(blocks.blockerId, userB), eq(blocks.blockedId, userA))
      )
    )
    .limit(1);
  return row !== undefined;
}

export async function getRelationship(
  viewerId: string,
  targetId: string
): Promise<Relationship> {
  if (viewerId === targetId) {
    return {
      isFollowing: false,
      isFollowedBy: false,
      followRequestSent: false,
      followRequestReceived: false,
      isBlocked: false,
    };
  }

  const [following, followedBy, reqSent, reqReceived, blocked] =
    await Promise.all([
      db
        .select({ id: follows.followerId })
        .from(follows)
        .where(
          and(
            eq(follows.followerId, viewerId),
            eq(follows.followingId, targetId)
          )
        )
        .limit(1),
      db
        .select({ id: follows.followerId })
        .from(follows)
        .where(
          and(
            eq(follows.followerId, targetId),
            eq(follows.followingId, viewerId)
          )
        )
        .limit(1),
      db
        .select({ id: followRequests.requesterId })
        .from(followRequests)
        .where(
          and(
            eq(followRequests.requesterId, viewerId),
            eq(followRequests.targetId, targetId)
          )
        )
        .limit(1),
      db
        .select({ id: followRequests.requesterId })
        .from(followRequests)
        .where(
          and(
            eq(followRequests.requesterId, targetId),
            eq(followRequests.targetId, viewerId)
          )
        )
        .limit(1),
      db
        .select({ id: blocks.blockerId })
        .from(blocks)
        .where(
          and(eq(blocks.blockerId, viewerId), eq(blocks.blockedId, targetId))
        )
        .limit(1),
    ]);

  return {
    isFollowing: following.length > 0,
    isFollowedBy: followedBy.length > 0,
    followRequestSent: reqSent.length > 0,
    followRequestReceived: reqReceived.length > 0,
    isBlocked: blocked.length > 0,
  };
}

export async function getProfileViewByHandle(
  handle: string,
  viewerId?: string
): Promise<ProfileView> {
  const [target] = await db
    .select()
    .from(users)
    .where(eq(users.handle, handle.toLowerCase()))
    .limit(1);

  if (!target) throw Errors.notFound("User");

  if (viewerId && viewerId !== target.id) {
    if (await hasBlockBetween(viewerId, target.id)) {
      throw Errors.notFound("User");
    }
    const relationship = await getRelationship(viewerId, target.id);
    return { profile: toPublicProfile(target), relationship };
  }

  return {
    profile: toPublicProfile(target),
    relationship: viewerId ? await getRelationship(viewerId, target.id) : null,
  };
}

export async function followUser(
  viewerId: string,
  targetId: string
): Promise<FollowActionResponse> {
  if (viewerId === targetId) {
    throw Errors.badRequest("You cannot follow yourself");
  }

  const [target] = await db
    .select()
    .from(users)
    .where(eq(users.id, targetId))
    .limit(1);

  if (!target) throw Errors.notFound("User");

  if (await hasBlockBetween(viewerId, targetId)) {
    throw Errors.forbidden("You cannot follow this user");
  }

  if (target.isPrivate) {
    const [existingFollow] = await db
      .select({ id: follows.followerId })
      .from(follows)
      .where(
        and(eq(follows.followerId, viewerId), eq(follows.followingId, targetId))
      )
      .limit(1);

    if (existingFollow) {
      return { status: "following", followersCount: target.followersCount };
    }

    const insertedReq = await db
      .insert(followRequests)
      .values({ requesterId: viewerId, targetId })
      .onConflictDoNothing()
      .returning({ requesterId: followRequests.requesterId });

    if (insertedReq.length > 0) {
      await publishIdentityEvent("follow.requested", {
        actorId: viewerId,
        targetId,
      });
    }

    return { status: "requested", followersCount: target.followersCount };
  }

  const result = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(follows)
      .values({ followerId: viewerId, followingId: targetId })
      .onConflictDoNothing()
      .returning({ followerId: follows.followerId });

    if (inserted.length === 0) {
      return { newlyFollowed: false, followersCount: target.followersCount };
    }

    await tx
      .update(users)
      .set({ followingCount: sql`${users.followingCount} + 1` })
      .where(eq(users.id, viewerId));

    const [updatedTarget] = await tx
      .update(users)
      .set({ followersCount: sql`${users.followersCount} + 1` })
      .where(eq(users.id, targetId))
      .returning({ followersCount: users.followersCount });

    return {
      newlyFollowed: true,
      followersCount: updatedTarget?.followersCount ?? target.followersCount + 1,
    };
  });

  if (result.newlyFollowed) {
    await publishIdentityEvent("user.followed", {
      actorId: viewerId,
      targetId,
    });
  }

  return { status: "following", followersCount: result.followersCount };
}

export async function unfollowUser(
  viewerId: string,
  targetId: string
): Promise<FollowActionResponse> {
  const [target] = await db
    .select({ id: users.id, followersCount: users.followersCount })
    .from(users)
    .where(eq(users.id, targetId))
    .limit(1);

  if (!target) throw Errors.notFound("User");

  const followersCount = await db.transaction(async (tx) => {
    // Also cancel any pending follow request
    await tx
      .delete(followRequests)
      .where(
        and(
          eq(followRequests.requesterId, viewerId),
          eq(followRequests.targetId, targetId)
        )
      );

    const deleted = await tx
      .delete(follows)
      .where(
        and(eq(follows.followerId, viewerId), eq(follows.followingId, targetId))
      )
      .returning({ followerId: follows.followerId });

    if (deleted.length === 0) {
      return target.followersCount;
    }

    await tx
      .update(users)
      .set({ followingCount: sql`GREATEST(0, ${users.followingCount} - 1)` })
      .where(eq(users.id, viewerId));

    const [updatedTarget] = await tx
      .update(users)
      .set({ followersCount: sql`GREATEST(0, ${users.followersCount} - 1)` })
      .where(eq(users.id, targetId))
      .returning({ followersCount: users.followersCount });

    return updatedTarget?.followersCount ?? Math.max(0, target.followersCount - 1);
  });

  return { status: "not_following", followersCount };
}

export async function listFollowRequests(
  viewerId: string,
  limit: number,
  cursor?: string
): Promise<PaginatedFollowRequestsResponse> {
  const parsed = cursor ? decodeCursor(cursor) : null;

  const rows = await db
    .select({
      createdAt: followRequests.createdAt,
      user: {
        id: users.id,
        handle: users.handle,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
        isVerified: users.isVerified,
        isPrivate: users.isPrivate,
      },
    })
    .from(followRequests)
    .innerJoin(users, eq(users.id, followRequests.requesterId))
    .where(
      parsed
        ? and(
            eq(followRequests.targetId, viewerId),
            or(
              lt(followRequests.createdAt, parsed.createdAt),
              and(
                eq(followRequests.createdAt, parsed.createdAt),
                lt(followRequests.requesterId, parsed.id)
              )
            )
          )
        : eq(followRequests.targetId, viewerId)
    )
    .orderBy(desc(followRequests.createdAt), desc(followRequests.requesterId))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];

  return {
    items: page.map((r) => ({
      requester: toUserSummary(r.user),
      createdAt: r.createdAt.toISOString(),
    })),
    pageInfo: {
      hasMore,
      nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.user.id) : null,
    },
  };
}

export async function respondToFollowRequest(
  viewerId: string,
  requesterId: string,
  action: "accept" | "reject"
): Promise<void> {
  const acceptedNewFollow = await db.transaction(async (tx) => {
    const deleted = await tx
      .delete(followRequests)
      .where(
        and(
          eq(followRequests.requesterId, requesterId),
          eq(followRequests.targetId, viewerId)
        )
      )
      .returning({ requesterId: followRequests.requesterId });

    if (deleted.length === 0) {
      throw Errors.notFound("Follow request");
    }

    if (action !== "accept") return false;

    const inserted = await tx
      .insert(follows)
      .values({ followerId: requesterId, followingId: viewerId })
      .onConflictDoNothing()
      .returning({ followerId: follows.followerId });

    if (inserted.length === 0) return false;

    await tx
      .update(users)
      .set({ followingCount: sql`${users.followingCount} + 1` })
      .where(eq(users.id, requesterId));

    await tx
      .update(users)
      .set({ followersCount: sql`${users.followersCount} + 1` })
      .where(eq(users.id, viewerId));

    return true;
  });

  if (acceptedNewFollow) {
    await publishIdentityEvent("follow.accepted", {
      actorId: viewerId,
      requesterId,
    });
  }
}

export async function blockUser(
  viewerId: string,
  targetId: string
): Promise<void> {
  if (viewerId === targetId) {
    throw Errors.badRequest("You cannot block yourself");
  }

  const [target] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, targetId))
    .limit(1);

  if (!target) throw Errors.notFound("User");

  await db.transaction(async (tx) => {
    await tx
      .insert(blocks)
      .values({ blockerId: viewerId, blockedId: targetId })
      .onConflictDoNothing();

    // Remove pending follow requests in both directions
    await tx
      .delete(followRequests)
      .where(
        or(
          and(
            eq(followRequests.requesterId, viewerId),
            eq(followRequests.targetId, targetId)
          ),
          and(
            eq(followRequests.requesterId, targetId),
            eq(followRequests.targetId, viewerId)
          )
        )
      );

    // Sever viewer -> target follow if it exists
    const viewerFollowedTarget = await tx
      .delete(follows)
      .where(
        and(eq(follows.followerId, viewerId), eq(follows.followingId, targetId))
      )
      .returning({ followerId: follows.followerId });

    if (viewerFollowedTarget.length > 0) {
      await tx
        .update(users)
        .set({ followingCount: sql`GREATEST(0, ${users.followingCount} - 1)` })
        .where(eq(users.id, viewerId));
      await tx
        .update(users)
        .set({ followersCount: sql`GREATEST(0, ${users.followersCount} - 1)` })
        .where(eq(users.id, targetId));
    }

    // Sever target -> viewer follow if it exists
    const targetFollowedViewer = await tx
      .delete(follows)
      .where(
        and(eq(follows.followerId, targetId), eq(follows.followingId, viewerId))
      )
      .returning({ followerId: follows.followerId });

    if (targetFollowedViewer.length > 0) {
      await tx
        .update(users)
        .set({ followingCount: sql`GREATEST(0, ${users.followingCount} - 1)` })
        .where(eq(users.id, targetId));
      await tx
        .update(users)
        .set({ followersCount: sql`GREATEST(0, ${users.followersCount} - 1)` })
        .where(eq(users.id, viewerId));
    }
  });
}

export async function unblockUser(
  viewerId: string,
  targetId: string
): Promise<void> {
  await db
    .delete(blocks)
    .where(and(eq(blocks.blockerId, viewerId), eq(blocks.blockedId, targetId)));
}

async function assertCanViewConnections(
  target: Pick<UserRow, "id" | "isPrivate">,
  viewerId?: string
): Promise<void> {
  if (viewerId && viewerId !== target.id) {
    if (await hasBlockBetween(viewerId, target.id)) {
      throw Errors.notFound("User");
    }
  }
  if (!target.isPrivate || viewerId === target.id) return;
  if (!viewerId) throw Errors.forbidden("This account is private");

  const [rel] = await db
    .select({ id: follows.followerId })
    .from(follows)
    .where(
      and(eq(follows.followerId, viewerId), eq(follows.followingId, target.id))
    )
    .limit(1);

  if (!rel) throw Errors.forbidden("This account is private");
}

export async function listFollowers(
  targetId: string,
  limit: number,
  cursor?: string,
  viewerId?: string
): Promise<PaginatedUsersResponse> {
  const [target] = await db
    .select({ id: users.id, isPrivate: users.isPrivate })
    .from(users)
    .where(eq(users.id, targetId))
    .limit(1);

  if (!target) throw Errors.notFound("User");
  await assertCanViewConnections(target, viewerId);

  const parsed = cursor ? decodeCursor(cursor) : null;

  const rows = await db
    .select({
      createdAt: follows.createdAt,
      user: {
        id: users.id,
        handle: users.handle,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
        isVerified: users.isVerified,
        isPrivate: users.isPrivate,
      },
    })
    .from(follows)
    .innerJoin(users, eq(users.id, follows.followerId))
    .where(
      parsed
        ? and(
            eq(follows.followingId, targetId),
            or(
              lt(follows.createdAt, parsed.createdAt),
              and(
                eq(follows.createdAt, parsed.createdAt),
                lt(follows.followerId, parsed.id)
              )
            )
          )
        : eq(follows.followingId, targetId)
    )
    .orderBy(desc(follows.createdAt), desc(follows.followerId))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];

  return {
    items: page.map((r) => toUserSummary(r.user)),
    pageInfo: {
      hasMore,
      nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.user.id) : null,
    },
  };
}

export async function listFollowing(
  targetId: string,
  limit: number,
  cursor?: string,
  viewerId?: string
): Promise<PaginatedUsersResponse> {
  const [target] = await db
    .select({ id: users.id, isPrivate: users.isPrivate })
    .from(users)
    .where(eq(users.id, targetId))
    .limit(1);

  if (!target) throw Errors.notFound("User");
  await assertCanViewConnections(target, viewerId);

  const parsed = cursor ? decodeCursor(cursor) : null;

  const rows = await db
    .select({
      createdAt: follows.createdAt,
      user: {
        id: users.id,
        handle: users.handle,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
        isVerified: users.isVerified,
        isPrivate: users.isPrivate,
      },
    })
    .from(follows)
    .innerJoin(users, eq(users.id, follows.followingId))
    .where(
      parsed
        ? and(
            eq(follows.followerId, targetId),
            or(
              lt(follows.createdAt, parsed.createdAt),
              and(
                eq(follows.createdAt, parsed.createdAt),
                lt(follows.followingId, parsed.id)
              )
            )
          )
        : eq(follows.followerId, targetId)
    )
    .orderBy(desc(follows.createdAt), desc(follows.followingId))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];

  return {
    items: page.map((r) => toUserSummary(r.user)),
    pageInfo: {
      hasMore,
      nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.user.id) : null,
    },
  };
}

export async function canViewerAccessUser(
  targetId: string,
  viewerId?: string
): Promise<{ allowed: boolean; reason?: "not_found" | "blocked" | "private" }> {
  const [target] = await db
    .select({ id: users.id, isPrivate: users.isPrivate })
    .from(users)
    .where(eq(users.id, targetId))
    .limit(1);

  if (!target) return { allowed: false, reason: "not_found" };
  if (viewerId === target.id) return { allowed: true };

  if (viewerId && (await hasBlockBetween(viewerId, target.id))) {
    return { allowed: false, reason: "blocked" };
  }

  if (!target.isPrivate) return { allowed: true };
  if (!viewerId) return { allowed: false, reason: "private" };

  const [rel] = await db
    .select({ id: follows.followerId })
    .from(follows)
    .where(
      and(eq(follows.followerId, viewerId), eq(follows.followingId, target.id))
    )
    .limit(1);

  return rel ? { allowed: true } : { allowed: false, reason: "private" };
}

export const CELEBRITY_FOLLOWER_THRESHOLD = 10_000;

export async function getFollowerIdsForFanout(
  targetId: string,
  threshold = CELEBRITY_FOLLOWER_THRESHOLD
): Promise<{ isCelebrity: boolean; followerIds: string[] }> {
  const [target] = await db
    .select({ followersCount: users.followersCount })
    .from(users)
    .where(eq(users.id, targetId))
    .limit(1);

  if (!target) return { isCelebrity: false, followerIds: [] };
  if (target.followersCount >= threshold) {
    return { isCelebrity: true, followerIds: [] };
  }

  const rows = await db
    .select({ followerId: follows.followerId })
    .from(follows)
    .where(eq(follows.followingId, targetId))
    .limit(threshold);

  return {
    isCelebrity: false,
    followerIds: rows.map((r) => r.followerId),
  };
}

export async function getFollowingPartition(
  viewerId: string,
  threshold = CELEBRITY_FOLLOWER_THRESHOLD
): Promise<{ followingIds: string[]; celebrityFollowingIds: string[] }> {
  const rows = await db
    .select({
      id: users.id,
      followersCount: users.followersCount,
    })
    .from(follows)
    .innerJoin(users, eq(users.id, follows.followingId))
    .where(eq(follows.followerId, viewerId))
    .limit(2_000);

  const followingIds: string[] = [];
  const celebrityFollowingIds: string[] = [];

  for (const row of rows) {
    if (row.followersCount >= threshold) {
      celebrityFollowingIds.push(row.id);
    } else {
      followingIds.push(row.id);
    }
  }

  return { followingIds, celebrityFollowingIds };
}

export async function getBlockedUserIds(viewerId: string): Promise<string[]> {
  const rows = await db
    .select({
      blockerId: blocks.blockerId,
      blockedId: blocks.blockedId,
    })
    .from(blocks)
    .where(or(eq(blocks.blockerId, viewerId), eq(blocks.blockedId, viewerId)));

  const ids = new Set<string>();
  for (const row of rows) {
    ids.add(row.blockerId === viewerId ? row.blockedId : row.blockerId);
  }
  return [...ids];
}

export async function searchUsers(
  rawQuery: string,
  limit: number,
  viewerId?: string
): Promise<UserSummary[]> {
  const q = rawQuery.trim().replace(/^@/, "").toLowerCase();
  if (!q) return [];

  const escaped = q.replace(/[%_\\]/g, "\\$&");
  const blockedIds = viewerId ? await getBlockedUserIds(viewerId) : [];

  const scoreExpr = sql<number>`GREATEST(similarity(${users.handle}, ${q}), similarity(${users.displayName}, ${q}))`;
  const conditions = [
    or(
      ilike(users.handle, `${escaped}%`),
      ilike(users.handle, `%${escaped}%`),
      ilike(users.displayName, `%${escaped}%`),
      sql`similarity(${users.handle}, ${q}) > 0.2`,
      sql`similarity(${users.displayName}, ${q}) > 0.2`
    )!,
  ];

  if (blockedIds.length > 0) {
    conditions.push(notInArray(users.id, blockedIds));
  }

  const rows = await db
    .select({
      id: users.id,
      handle: users.handle,
      displayName: users.displayName,
      avatarUrl: users.avatarUrl,
      isVerified: users.isVerified,
      isPrivate: users.isPrivate,
    })
    .from(users)
    .where(and(...conditions))
    .orderBy(desc(scoreExpr), desc(users.followersCount))
    .limit(limit);

  return rows.map(toUserSummary);
}