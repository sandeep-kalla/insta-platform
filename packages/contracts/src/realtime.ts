import { z } from "zod";
import { PageInfoSchema } from "./common.js";
import { UserSummarySchema } from "./social.js";

export const ConversationTypeSchema = z.enum(["direct", "group"]);
export const MessageKindSchema = z.enum(["text", "media", "post_share"]);

export const CreateDirectConversationRequestSchema = z.object({
  targetUserId: z.string().uuid(),
});

export const CreateGroupConversationRequestSchema = z.object({
  title: z.string().trim().min(1).max(80),
  participantIds: z.array(z.string().uuid()).min(2).max(30),
});

export const SendMessageRequestSchema = z
  .object({
    kind: MessageKindSchema.default("text"),
    body: z.string().trim().min(1).max(2000).nullable().optional(),
    mediaId: z.string().uuid().nullable().optional(),
    sharedPostId: z.string().uuid().nullable().optional(),
    clientMessageId: z.string().trim().min(1).max(64).optional(),
  })
  .refine(
    (data) => {
      if (data.kind === "text") return Boolean(data.body);
      if (data.kind === "media") return Boolean(data.mediaId);
      if (data.kind === "post_share") return Boolean(data.sharedPostId);
      return false;
    },
    { message: "Message payload does not match its declared kind" }
  );

export const MarkReadRequestSchema = z.object({
  lastReadMessageId: z.string().uuid().optional(),
});

export const RawConversationSchema = z.object({
  id: z.string().uuid(),
  type: ConversationTypeSchema,
  title: z.string().nullable(),
  participantIds: z.array(z.string().uuid()),
  lastMessagePreview: z.string().nullable(),
  lastMessageAt: z.string().nullable(),
  hasUnread: z.boolean(),
  createdAt: z.string(),
});

export const ConversationViewSchema = RawConversationSchema.omit({
  participantIds: true,
}).extend({
  participants: z.array(UserSummarySchema),
});

export const PaginatedRawConversationsResponseSchema = z.object({
  items: z.array(RawConversationSchema),
  pageInfo: PageInfoSchema,
});

export const PaginatedConversationsResponseSchema = z.object({
  items: z.array(ConversationViewSchema),
  pageInfo: PageInfoSchema,
});

export const RawMessageSchema = z.object({
  id: z.string().uuid(),
  conversationId: z.string().uuid(),
  senderId: z.string().uuid(),
  kind: MessageKindSchema,
  body: z.string().nullable(),
  mediaId: z.string().uuid().nullable(),
  sharedPostId: z.string().uuid().nullable(),
  clientMessageId: z.string().nullable(),
  createdAt: z.string(),
});

export const MessageViewSchema = RawMessageSchema.omit({
  senderId: true,
}).extend({
  sender: UserSummarySchema,
});

export const PaginatedRawMessagesResponseSchema = z.object({
  items: z.array(RawMessageSchema),
  pageInfo: PageInfoSchema,
});

export const PaginatedMessagesResponseSchema = z.object({
  items: z.array(MessageViewSchema),
  pageInfo: PageInfoSchema,
});

export const NotificationTypeSchema = z.enum([
  "like",
  "comment",
  "reply",
  "follow",
  "follow_request",
  "follow_accept",
]);

export const RawNotificationSchema = z.object({
  id: z.string().uuid(),
  type: NotificationTypeSchema,
  actorId: z.string().uuid(),
  entityId: z.string().uuid().nullable(),
  previewText: z.string().nullable(),
  isRead: z.boolean(),
  createdAt: z.string(),
});

export const NotificationViewSchema = RawNotificationSchema.omit({
  actorId: true,
}).extend({
  actor: UserSummarySchema,
});

export const PaginatedRawNotificationsResponseSchema = z.object({
  items: z.array(RawNotificationSchema),
  pageInfo: PageInfoSchema,
});

export const PaginatedNotificationsResponseSchema = z.object({
  items: z.array(NotificationViewSchema),
  pageInfo: PageInfoSchema,
});

export const UnreadCountsSchema = z.object({
  notifications: z.number().int(),
  messages: z.number().int(),
});

export const RegisterDeviceTokenRequestSchema = z.object({
  platform: z.enum(["ios", "android", "web"]),
  token: z.string().trim().min(20).max(512),
});

export const UnregisterDeviceTokenRequestSchema = z.object({
  token: z.string().trim().min(20).max(512),
});

export interface PushNotificationJobData {
  recipientId: string;
  title: string;
  body: string;
  data: Record<string, string>;
}

export type CreateDirectConversationRequest = z.infer<
  typeof CreateDirectConversationRequestSchema
>;
export type CreateGroupConversationRequest = z.infer<
  typeof CreateGroupConversationRequestSchema
>;
export type SendMessageRequest = z.infer<typeof SendMessageRequestSchema>;
export type RawConversation = z.infer<typeof RawConversationSchema>;
export type ConversationView = z.infer<typeof ConversationViewSchema>;
export type PaginatedRawConversationsResponse = z.infer<
  typeof PaginatedRawConversationsResponseSchema
>;
export type PaginatedConversationsResponse = z.infer<
  typeof PaginatedConversationsResponseSchema
>;
export type RawMessage = z.infer<typeof RawMessageSchema>;
export type MessageView = z.infer<typeof MessageViewSchema>;
export type PaginatedRawMessagesResponse = z.infer<
  typeof PaginatedRawMessagesResponseSchema
>;
export type PaginatedMessagesResponse = z.infer<
  typeof PaginatedMessagesResponseSchema
>;
export type NotificationType = z.infer<typeof NotificationTypeSchema>;
export type RawNotification = z.infer<typeof RawNotificationSchema>;
export type NotificationView = z.infer<typeof NotificationViewSchema>;
export type PaginatedRawNotificationsResponse = z.infer<
  typeof PaginatedRawNotificationsResponseSchema
>;
export type PaginatedNotificationsResponse = z.infer<
  typeof PaginatedNotificationsResponseSchema
>;
export type UnreadCounts = z.infer<typeof UnreadCountsSchema>;
export type RegisterDeviceTokenRequest = z.infer<
  typeof RegisterDeviceTokenRequestSchema
>;