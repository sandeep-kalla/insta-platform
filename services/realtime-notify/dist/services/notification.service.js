import { and, desc, eq, inArray, lt, or } from "drizzle-orm";
import { db } from "../db/index.js";
import { deviceTokens, notifications, } from "../db/schema.js";
import { decodeCursor, encodeCursor } from "../lib/cursor.js";
import { enqueuePush } from "../lib/push-queue.js";
import { emitToUser } from "../realtime/hub.js";
import { emitUnreadCounts, getUnreadCounts } from "./unread.service.js";
export { getUnreadCounts };
function toRawNotification(row) {
    return {
        id: row.id,
        type: row.type,
        actorId: row.actorId,
        entityId: row.entityId,
        previewText: row.previewText,
        isRead: row.isRead,
        createdAt: row.createdAt.toISOString(),
    };
}
function pushCopyForType(type, previewText) {
    switch (type) {
        case "like":
            return { title: "New like", body: "Someone liked your post" };
        case "comment":
            return {
                title: "New comment",
                body: previewText ?? "Someone commented on your post",
            };
        case "reply":
            return {
                title: "New reply",
                body: previewText ?? "Someone replied to your comment",
            };
        case "follow":
            return { title: "New follower", body: "Someone started following you" };
        case "follow_request":
            return {
                title: "Follow request",
                body: "Someone requested to follow you",
            };
        case "follow_accept":
            return {
                title: "Request accepted",
                body: "Your follow request was accepted",
            };
    }
}
export async function createNotification(params) {
    // Never notify a user about their own action
    if (params.recipientId === params.actorId)
        return null;
    const [created] = await db
        .insert(notifications)
        .values({
        recipientId: params.recipientId,
        actorId: params.actorId,
        type: params.type,
        entityId: params.entityId ?? null,
        previewText: params.previewText ?? null,
    })
        .returning();
    if (!created)
        return null;
    const raw = toRawNotification(created);
    emitToUser(params.recipientId, "notification:new", raw);
    await emitUnreadCounts(params.recipientId);
    const copy = pushCopyForType(params.type, params.previewText);
    await enqueuePush({
        recipientId: params.recipientId,
        title: copy.title,
        body: copy.body,
        data: {
            type: params.type,
            notificationId: raw.id,
            ...(raw.entityId ? { entityId: raw.entityId } : {}),
        },
    });
    return raw;
}
export async function listNotifications(params) {
    const parsed = params.cursor ? decodeCursor(params.cursor) : null;
    const conditions = [eq(notifications.recipientId, params.recipientId)];
    if (parsed) {
        conditions.push(or(lt(notifications.createdAt, parsed.createdAt), and(eq(notifications.createdAt, parsed.createdAt), lt(notifications.id, parsed.id))));
    }
    const rows = await db
        .select()
        .from(notifications)
        .where(and(...conditions))
        .orderBy(desc(notifications.createdAt), desc(notifications.id))
        .limit(params.limit + 1);
    const hasMore = rows.length > params.limit;
    const page = hasMore ? rows.slice(0, params.limit) : rows;
    const last = page[page.length - 1];
    return {
        items: page.map(toRawNotification),
        pageInfo: {
            hasMore,
            nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
        },
    };
}
export async function markAllNotificationsRead(recipientId) {
    await db
        .update(notifications)
        .set({ isRead: true })
        .where(and(eq(notifications.recipientId, recipientId), eq(notifications.isRead, false)));
    await emitUnreadCounts(recipientId);
}
export async function registerDeviceToken(userId, input) {
    const now = new Date();
    await db
        .insert(deviceTokens)
        .values({
        userId,
        platform: input.platform,
        token: input.token,
        updatedAt: now,
    })
        .onConflictDoUpdate({
        target: deviceTokens.token,
        set: {
            userId,
            platform: input.platform,
            updatedAt: now,
        },
    });
}
export async function unregisterDeviceToken(userId, token) {
    await db
        .delete(deviceTokens)
        .where(and(eq(deviceTokens.userId, userId), eq(deviceTokens.token, token)));
}
export async function getUserDeviceTokens(userId) {
    return db
        .select({ platform: deviceTokens.platform, token: deviceTokens.token })
        .from(deviceTokens)
        .where(eq(deviceTokens.userId, userId));
}
export async function removeDeviceTokensByValues(tokens) {
    if (tokens.length === 0)
        return;
    await db.delete(deviceTokens).where(inArray(deviceTokens.token, tokens));
}
//# sourceMappingURL=notification.service.js.map