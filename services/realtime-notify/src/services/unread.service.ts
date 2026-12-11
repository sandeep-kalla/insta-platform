import { and, eq, or, sql } from "drizzle-orm";
import type { UnreadCounts } from "@insta/contracts";
import { db } from "../db/index.js";
import {
  conversationParticipants,
  conversations,
  notifications,
} from "../db/schema.js";
import { emitToUser } from "../realtime/hub.js";

export async function countUnreadConversations(userId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(conversationParticipants)
    .innerJoin(
      conversations,
      eq(conversations.id, conversationParticipants.conversationId)
    )
    .where(
      and(
        eq(conversationParticipants.userId, userId),
        sql`${conversations.lastMessageAt} IS NOT NULL`,
        or(
          sql`${conversationParticipants.lastReadAt} IS NULL`,
          sql`${conversations.lastMessageAt} > ${conversationParticipants.lastReadAt}`
        )
      )
    );

  return row?.count ?? 0;
}

export async function getUnreadCounts(userId: string): Promise<UnreadCounts> {
  const [[notifRow], unreadDms] = await Promise.all([
    db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(notifications)
      .where(
        and(
          eq(notifications.recipientId, userId),
          eq(notifications.isRead, false)
        )
      ),
    countUnreadConversations(userId),
  ]);

  return {
    notifications: notifRow?.count ?? 0,
    messages: unreadDms,
  };
}

export async function emitUnreadCounts(userId: string): Promise<UnreadCounts> {
  const counts = await getUnreadCounts(userId);
  emitToUser(userId, "unread:counts", counts);
  return counts;
}