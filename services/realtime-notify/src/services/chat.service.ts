import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import type {
  PaginatedRawConversationsResponse,
  PaginatedRawMessagesResponse,
  RawConversation,
  RawMessage,
  SendMessageRequest,
} from "@insta/contracts";
import { Errors } from "@insta/shared-errors";
import { db } from "../db/index.js";
import {
  conversationParticipants,
  conversations,
  messages,
  type ConversationRow,
  type MessageRow,
} from "../db/schema.js";
import { decodeCursor, encodeCursor } from "../lib/cursor.js";
import { enqueuePush } from "../lib/push-queue.js";
import { emitToUser } from "../realtime/hub.js";
import { emitUnreadCounts } from "./unread.service.js";

function toRawMessage(row: MessageRow): RawMessage {
  return {
    id: row.id,
    conversationId: row.conversationId,
    senderId: row.senderId,
    kind: row.kind as RawMessage["kind"],
    body: row.body,
    mediaId: row.mediaId,
    sharedPostId: row.sharedPostId,
    clientMessageId: row.clientMessageId,
    createdAt: row.createdAt.toISOString(),
  };
}

function makeMessagePreview(input: SendMessageRequest): string {
  if (input.kind === "text" && input.body) {
    return input.body.slice(0, 140);
  }
  if (input.kind === "media") return "Sent a photo or video";
  return "Shared a post";
}

async function hydrateRawConversations(
  rows: Array<{ conv: ConversationRow; lastReadAt: Date | null }>
): Promise<RawConversation[]> {
  if (rows.length === 0) return [];
  const convIds = rows.map((r) => r.conv.id);

  const parts = await db
    .select({
      conversationId: conversationParticipants.conversationId,
      userId: conversationParticipants.userId,
    })
    .from(conversationParticipants)
    .where(inArray(conversationParticipants.conversationId, convIds));

  const participantsByConv = new Map<string, string[]>();
  for (const p of parts) {
    const list = participantsByConv.get(p.conversationId) ?? [];
    list.push(p.userId);
    participantsByConv.set(p.conversationId, list);
  }

  return rows.map(({ conv, lastReadAt }) => {
    const hasUnread =
      conv.lastMessageAt !== null &&
      (lastReadAt === null || conv.lastMessageAt > lastReadAt);

    return {
      id: conv.id,
      type: conv.type as RawConversation["type"],
      title: conv.title,
      participantIds: participantsByConv.get(conv.id) ?? [],
      lastMessagePreview: conv.lastMessagePreview,
      lastMessageAt: conv.lastMessageAt?.toISOString() ?? null,
      hasUnread,
      createdAt: conv.createdAt.toISOString(),
    };
  });
}

export async function isConversationParticipant(
  conversationId: string,
  userId: string
): Promise<boolean> {
  const [row] = await db
    .select({ userId: conversationParticipants.userId })
    .from(conversationParticipants)
    .where(
      and(
        eq(conversationParticipants.conversationId, conversationId),
        eq(conversationParticipants.userId, userId)
      )
    )
    .limit(1);
  return row !== undefined;
}

export async function getOrCreateDirectConversation(
  viewerId: string,
  targetUserId: string
): Promise<RawConversation> {
  if (viewerId === targetUserId) {
    throw Errors.badRequest("Cannot start a direct conversation with yourself");
  }

  const directKey = [viewerId, targetUserId].sort().join(":");

  const conv = await db.transaction(async (tx) => {
    await tx
      .insert(conversations)
      .values({
        type: "direct",
        directKey,
        createdBy: viewerId,
      })
      .onConflictDoNothing({ target: conversations.directKey });

    const [found] = await tx
      .select()
      .from(conversations)
      .where(eq(conversations.directKey, directKey))
      .limit(1);

    if (!found) throw Errors.badRequest("Could not initialize conversation");

    await tx
      .insert(conversationParticipants)
      .values([
        { conversationId: found.id, userId: viewerId, role: "member" },
        { conversationId: found.id, userId: targetUserId, role: "member" },
      ])
      .onConflictDoNothing();

    return found;
  });

  const [participant] = await db
    .select({ lastReadAt: conversationParticipants.lastReadAt })
    .from(conversationParticipants)
    .where(
      and(
        eq(conversationParticipants.conversationId, conv.id),
        eq(conversationParticipants.userId, viewerId)
      )
    )
    .limit(1);

  const [hydrated] = await hydrateRawConversations([
    { conv, lastReadAt: participant?.lastReadAt ?? null },
  ]);
  if (!hydrated) throw Errors.notFound("Conversation");
  return hydrated;
}

export async function createGroupConversation(
  creatorId: string,
  title: string,
  participantIds: string[]
): Promise<RawConversation> {
  const members = [...new Set([creatorId, ...participantIds])];
  if (members.length < 3) {
    throw Errors.badRequest("Group chats require at least 3 participants");
  }

  const conv = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(conversations)
      .values({
        type: "group",
        title,
        createdBy: creatorId,
      })
      .returning();

    if (!created) throw Errors.badRequest("Could not create group chat");

    await tx.insert(conversationParticipants).values(
      members.map((userId) => ({
        conversationId: created.id,
        userId,
        role: userId === creatorId ? "admin" : "member",
      }))
    );

    return created;
  });

  const [hydrated] = await hydrateRawConversations([
    { conv, lastReadAt: null },
  ]);
  if (!hydrated) throw Errors.notFound("Conversation");
  return hydrated;
}

export async function listConversations(params: {
  userId: string;
  limit: number;
  cursor?: string;
}): Promise<PaginatedRawConversationsResponse> {
  const parsed = params.cursor ? decodeCursor(params.cursor) : null;
  const sortTs = sql<Date>`COALESCE(${conversations.lastMessageAt}, ${conversations.createdAt})`;

  const conditions = [eq(conversationParticipants.userId, params.userId)];
  if (parsed) {
    conditions.push(
      or(
        sql`${sortTs} < ${parsed.createdAt}`,
        and(sql`${sortTs} = ${parsed.createdAt}`, lt(conversations.id, parsed.id))
      )!
    );
  }

  const rows = await db
    .select({
      conv: conversations,
      lastReadAt: conversationParticipants.lastReadAt,
      sortTime: sortTs,
    })
    .from(conversationParticipants)
    .innerJoin(
      conversations,
      eq(conversations.id, conversationParticipants.conversationId)
    )
    .where(and(...conditions))
    .orderBy(desc(sortTs), desc(conversations.id))
    .limit(params.limit + 1);

  const hasMore = rows.length > params.limit;
  const page = hasMore ? rows.slice(0, params.limit) : rows;
  const last = page[page.length - 1];

  return {
    items: await hydrateRawConversations(
      page.map((r) => ({ conv: r.conv, lastReadAt: r.lastReadAt }))
    ),
    pageInfo: {
      hasMore,
      nextCursor:
        hasMore && last
          ? encodeCursor(new Date(last.sortTime), last.conv.id)
          : null,
    },
  };
}

export async function listMessages(params: {
  conversationId: string;
  viewerId: string;
  limit: number;
  cursor?: string;
}): Promise<PaginatedRawMessagesResponse> {
  if (!(await isConversationParticipant(params.conversationId, params.viewerId))) {
    throw Errors.forbidden("You are not a participant of this conversation");
  }

  const parsed = params.cursor ? decodeCursor(params.cursor) : null;
  const conditions = [eq(messages.conversationId, params.conversationId)];

  if (parsed) {
    conditions.push(
      or(
        lt(messages.createdAt, parsed.createdAt),
        and(
          eq(messages.createdAt, parsed.createdAt),
          lt(messages.id, parsed.id)
        )
      )!
    );
  }

  const rows = await db
    .select()
    .from(messages)
    .where(and(...conditions))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(params.limit + 1);

  const hasMore = rows.length > params.limit;
  const page = hasMore ? rows.slice(0, params.limit) : rows;
  const last = page[page.length - 1];

  return {
    items: page.map(toRawMessage),
    pageInfo: {
      hasMore,
      nextCursor:
        hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
    },
  };
}

export async function sendMessage(
  conversationId: string,
  senderId: string,
  input: SendMessageRequest
): Promise<RawMessage> {
  const participants = await db
    .select({
      userId: conversationParticipants.userId,
      muted: conversationParticipants.muted,
    })
    .from(conversationParticipants)
    .where(eq(conversationParticipants.conversationId, conversationId));

  if (!participants.some((p) => p.userId === senderId)) {
    throw Errors.forbidden("You are not a participant of this conversation");
  }

  // Idempotent return on retried mobile send with clientMessageId
  if (input.clientMessageId) {
    const [existing] = await db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          eq(messages.senderId, senderId),
          eq(messages.clientMessageId, input.clientMessageId)
        )
      )
      .limit(1);

    if (existing) return toRawMessage(existing);
  }

  const preview = makeMessagePreview(input);

  const created = await db.transaction(async (tx) => {
    const [msg] = await tx
      .insert(messages)
      .values({
        conversationId,
        senderId,
        kind: input.kind,
        body: input.body ?? null,
        mediaId: input.mediaId ?? null,
        sharedPostId: input.sharedPostId ?? null,
        clientMessageId: input.clientMessageId ?? null,
      })
      .returning();

    if (!msg) throw Errors.badRequest("Could not persist message");

    await tx
      .update(conversations)
      .set({
        lastMessageId: msg.id,
        lastMessagePreview: preview,
        lastMessageAt: msg.createdAt,
        updatedAt: msg.createdAt,
      })
      .where(eq(conversations.id, conversationId));

    // Mark sender as caught up automatically
    await tx
      .update(conversationParticipants)
      .set({
        lastReadMessageId: msg.id,
        lastReadAt: msg.createdAt,
      })
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.userId, senderId)
        )
      );

    return msg;
  });

  const rawMsg = toRawMessage(created);

  // Fan out realtime Socket.IO event to every participant's personal room
  for (const participant of participants) {
    emitToUser(participant.userId, "message:new", rawMsg);

    if (participant.userId !== senderId) {
      await emitUnreadCounts(participant.userId);

      if (!participant.muted) {
        await enqueuePush({
          recipientId: participant.userId,
          title: "New message",
          body: preview,
          data: {
            type: "dm",
            conversationId,
            messageId: rawMsg.id,
          },
        });
      }
    }
  }

  return rawMsg;
}

export async function markConversationRead(
  conversationId: string,
  userId: string,
  lastReadMessageId?: string
): Promise<{ lastReadAt: string; lastReadMessageId: string | null }> {
  const participants = await db
    .select({ userId: conversationParticipants.userId })
    .from(conversationParticipants)
    .where(eq(conversationParticipants.conversationId, conversationId));

  if (!participants.some((p) => p.userId === userId)) {
    throw Errors.forbidden("You are not a participant of this conversation");
  }

  let resolvedMessageId = lastReadMessageId ?? null;
  if (!resolvedMessageId) {
    const [conv] = await db
      .select({ lastMessageId: conversations.lastMessageId })
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);
    resolvedMessageId = conv?.lastMessageId ?? null;
  }

  const now = new Date();
  await db
    .update(conversationParticipants)
    .set({
      lastReadAt: now,
      ...(resolvedMessageId ? { lastReadMessageId: resolvedMessageId } : {}),
    })
    .where(
      and(
        eq(conversationParticipants.conversationId, conversationId),
        eq(conversationParticipants.userId, userId)
      )
    );

  const payload = {
    conversationId,
    userId,
    lastReadMessageId: resolvedMessageId,
    lastReadAt: now.toISOString(),
  };

  for (const p of participants) {
    emitToUser(p.userId, "conversation:read", payload);
  }
  await emitUnreadCounts(userId);

  return {
    lastReadAt: payload.lastReadAt,
    lastReadMessageId: resolvedMessageId,
  };
}

