import { eq, inArray, sql } from "drizzle-orm";
import { Errors } from "@insta/shared-errors";
import { db } from "../db/index.js";
import { users } from "../db/schema.js";
export function toPublicProfile(row) {
    return {
        id: row.id,
        handle: row.handle,
        displayName: row.displayName,
        bio: row.bio,
        websiteUrl: row.websiteUrl,
        avatarUrl: row.avatarUrl,
        isPrivate: row.isPrivate,
        isVerified: row.isVerified,
        followersCount: row.followersCount,
        followingCount: row.followingCount,
        postsCount: row.postsCount,
        createdAt: row.createdAt.toISOString(),
    };
}
export function toMeProfile(row) {
    return {
        ...toPublicProfile(row),
        email: row.email,
    };
}
export async function getUserById(userId) {
    const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
    if (!user)
        throw Errors.notFound("User");
    return toMeProfile(user);
}
export async function getUserByHandle(handle) {
    const [user] = await db
        .select()
        .from(users)
        .where(eq(users.handle, handle.toLowerCase()))
        .limit(1);
    if (!user)
        throw Errors.notFound("User");
    return toPublicProfile(user);
}
export async function updateUserProfile(userId, input) {
    const [updated] = await db
        .update(users)
        .set({
        ...(input.displayName !== undefined
            ? { displayName: input.displayName }
            : {}),
        ...(input.bio !== undefined ? { bio: input.bio } : {}),
        ...(input.websiteUrl !== undefined
            ? { websiteUrl: input.websiteUrl }
            : {}),
        ...(input.isPrivate !== undefined ? { isPrivate: input.isPrivate } : {}),
        updatedAt: new Date(),
    })
        .where(eq(users.id, userId))
        .returning();
    if (!updated)
        throw Errors.notFound("User");
    return toMeProfile(updated);
}
export async function updateUserAvatar(userId, avatarUrl) {
    const [updated] = await db
        .update(users)
        .set({ avatarUrl, updatedAt: new Date() })
        .where(eq(users.id, userId))
        .returning();
    if (!updated)
        throw Errors.notFound("User");
    return toMeProfile(updated);
}
export async function getUserSummariesByIds(userIds) {
    const uniqueIds = [...new Set(userIds)];
    if (uniqueIds.length === 0)
        return [];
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
        .where(inArray(users.id, uniqueIds));
    return rows;
}
export async function adjustUserPostsCount(userId, delta) {
    await db
        .update(users)
        .set({
        postsCount: sql `GREATEST(0, ${users.postsCount} + ${delta})`,
        updatedAt: new Date(),
    })
        .where(eq(users.id, userId));
}
//# sourceMappingURL=user.service.js.map