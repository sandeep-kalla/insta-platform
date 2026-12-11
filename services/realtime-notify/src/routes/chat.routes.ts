import { z } from "zod";
import {
  CreateDirectConversationRequestSchema,
  CreateGroupConversationRequestSchema,
  CursorPaginationQuerySchema,
  MarkReadRequestSchema,
  PaginatedRawConversationsResponseSchema,
  PaginatedRawMessagesResponseSchema,
  RawConversationSchema,
  RawMessageSchema,
  SendMessageRequestSchema,
} from "@insta/contracts";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import {
  createGroupConversation,
  getOrCreateDirectConversation,
  listConversations,
  listMessages,
  markConversationRead,
  sendMessage,
} from "../services/chat.service.js";

export async function chatRoutes(app: TypedFastifyInstance) {
  app.post(
    "/internal/chat/conversations/direct",
    {
      schema: {
        body: CreateDirectConversationRequestSchema.extend({
          viewerId: z.string().uuid(),
        }),
        response: { 200: RawConversationSchema },
      },
    },
    async (request) =>
      getOrCreateDirectConversation(
        request.body.viewerId,
        request.body.targetUserId
      )
  );

  app.post(
    "/internal/chat/conversations/group",
    {
      schema: {
        body: CreateGroupConversationRequestSchema.extend({
          creatorId: z.string().uuid(),
        }),
        response: { 201: RawConversationSchema },
      },
    },
    async (request, reply) => {
      const conv = await createGroupConversation(
        request.body.creatorId,
        request.body.title,
        request.body.participantIds
      );
      return reply.status(201).send(conv);
    }
  );

  app.get(
    "/internal/chat/users/:userId/conversations",
    {
      schema: {
        params: z.object({ userId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema,
        response: { 200: PaginatedRawConversationsResponseSchema },
      },
    },
    async (request) =>
      listConversations({
        userId: request.params.userId,
        limit: request.query.limit,
        cursor: request.query.cursor,
      })
  );

  app.get(
    "/internal/chat/conversations/:conversationId/messages",
    {
      schema: {
        params: z.object({ conversationId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema.extend({
          viewerId: z.string().uuid(),
        }),
        response: { 200: PaginatedRawMessagesResponseSchema },
      },
    },
    async (request) =>
      listMessages({
        conversationId: request.params.conversationId,
        viewerId: request.query.viewerId,
        limit: request.query.limit,
        cursor: request.query.cursor,
      })
  );

  app.post(
    "/internal/chat/conversations/:conversationId/messages",
    {
      schema: {
        params: z.object({ conversationId: z.string().uuid() }),
        body: SendMessageRequestSchema.and(
          z.object({ senderId: z.string().uuid() })
        ),
        response: { 201: RawMessageSchema },
      },
    },
    async (request, reply) => {
      const { senderId, ...input } = request.body;
      const msg = await sendMessage(
        request.params.conversationId,
        senderId,
        input
      );
      return reply.status(201).send(msg);
    }
  );

  app.post(
    "/internal/chat/conversations/:conversationId/read",
    {
      schema: {
        params: z.object({ conversationId: z.string().uuid() }),
        body: MarkReadRequestSchema.extend({ userId: z.string().uuid() }),
        response: {
          200: z.object({
            lastReadAt: z.string(),
            lastReadMessageId: z.string().uuid().nullable(),
          }),
        },
      },
    },
    async (request) =>
      markConversationRead(
        request.params.conversationId,
        request.body.userId,
        request.body.lastReadMessageId
      )
  );
}