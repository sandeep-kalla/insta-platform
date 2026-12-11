import {
  boolean,
  index,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const chatSchema = pgSchema("chat");
export const notifySchema = pgSchema("notify");

export const conversations = chatSchema.table(
  "conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    type: varchar("type", { length: 16 }).notNull(), // direct | group
    directKey: varchar("direct_key", { length: 80 }).unique(), // sorted "uuidA:uuidB" for atomic 1:1 dedupe
    title: varchar("title", { length: 80 }),
    createdBy: uuid("created_by").notNull(),
    lastMessageId: uuid("last_message_id"),
    lastMessagePreview: varchar("last_message_preview", { length: 160 }),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("conversations_last_msg_idx").on(table.lastMessageAt, table.id),
  ]
);

export const conversationParticipants = chatSchema.table(
  "conversation_participants",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    role: varchar("role", { length: 16 }).notNull().default("member"), // member | admin
    lastReadMessageId: uuid("last_read_message_id"),
    lastReadAt: timestamp("last_read_at", { withTimezone: true }),
    muted: boolean("muted").notNull().default(false),
    joinedAt: timestamp("joined_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.conversationId, table.userId] }),
    index("conv_participants_user_idx").on(table.userId),
  ]
);

export const messages = chatSchema.table(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    senderId: uuid("sender_id").notNull(),
    kind: varchar("kind", { length: 20 }).notNull().default("text"), // text | media | post_share
    body: text("body"),
    mediaId: uuid("media_id"),
    sharedPostId: uuid("shared_post_id"),
    clientMessageId: varchar("client_message_id", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("messages_conv_created_idx").on(
      table.conversationId,
      table.createdAt,
      table.id
    ),
    uniqueIndex("messages_client_id_uidx").on(
      table.conversationId,
      table.senderId,
      table.clientMessageId
    ),
  ]
);

export const notifications = notifySchema.table(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    recipientId: uuid("recipient_id").notNull(),
    actorId: uuid("actor_id").notNull(),
    type: varchar("type", { length: 24 }).notNull(), // like | comment | reply | follow | follow_request | follow_accept
    entityId: uuid("entity_id"),
    previewText: varchar("preview_text", { length: 160 }),
    isRead: boolean("is_read").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("notifications_recipient_created_idx").on(
      table.recipientId,
      table.createdAt,
      table.id
    ),
    index("notifications_recipient_unread_idx").on(
      table.recipientId,
      table.isRead
    ),
  ]
);

export const deviceTokens = notifySchema.table(
  "device_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull(),
    platform: varchar("platform", { length: 16 }).notNull(), // ios | android | web
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("device_tokens_user_idx").on(table.userId)]
);

export type ConversationRow = typeof conversations.$inferSelect;
export type MessageRow = typeof messages.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;