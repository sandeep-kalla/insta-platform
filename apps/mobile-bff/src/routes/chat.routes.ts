import { z } from "zod";
import {
  ConversationViewSchema,
  CreateDirectConversationRequestSchema,
  CreateGroupConversationRequestSchema,
  CursorPaginationQuerySchema,
  MarkReadRequestSchema,
  MessageViewSchema,
  PaginatedConversationsResponseSchema,
  PaginatedMessagesResponseSchema,
  SendMessageRequestSchema,
} from "@insta/contracts";
import { Errors } from "@insta/shared-errors";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import { hydrateConversations, hydrateMessages } from "../lib/hydrate.js";
import { identityClient } from "../lib/identity-client.js";
import { realtimeClient } from "../lib/realtime-client.js";
import { requireAuth } from "../plugins/auth.js";

export async function chatRoutes(app: TypedFastifyInstance) {
  app.post(
    "/v1/conversations/direct",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Chat"],
        security: [{ bearerAuth: [] }],
        body: CreateDirectConversationRequestSchema,
        response: { 200: ConversationViewSchema },
      },
    },
    async (request) => {
      const viewerId = request.authUser!.userId;
      const meta = { requestId: request.id };

      // Enforce block boundaries before starting a DM thread
      const blockedIds = await identityClient.getBlockedIds(viewerId, meta);
      if (blockedIds.includes(request.body.targetUserId)) {
        throw Errors.forbidden("You cannot message this user");
      }

      const raw = await realtimeClient.getOrCreateDirect(
        viewerId,
        request.body.targetUserId,
        meta
      );
      const [hydrated] = await hydrateConversations([raw], request.id);
      if (!hydrated) throw Errors.notFound("Conversation");
      return hydrated;
    }
  );

  app.post(
    "/v1/conversations/group",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Chat"],
        security: [{ bearerAuth: [] }],
        body: CreateGroupConversationRequestSchema,
        response: { 201: ConversationViewSchema },
      },
    },
    async (request, reply) => {
      const viewerId = request.authUser!.userId;
      const meta = { requestId: request.id };

      const blockedIds = new Set(
        await identityClient.getBlockedIds(viewerId, meta)
      );
      if (request.body.participantIds.some((id) => blockedIds.has(id))) {
        throw Errors.forbidden("Cannot add blocked users to a group chat");
      }

      const raw = await realtimeClient.createGroup(viewerId, request.body, meta);
      const [hydrated] = await hydrateConversations([raw], request.id);
      if (!hydrated) throw Errors.notFound("Conversation");
      return reply.status(201).send(hydrated);
    }
  );

  app.get(
    "/v1/conversations",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Chat"],
        security: [{ bearerAuth: [] }],
        querystring: CursorPaginationQuerySchema,
        response: { 200: PaginatedConversationsResponseSchema },
      },
    },
    async (request) => {
      const page = await realtimeClient.listConversations(
        request.authUser!.userId,
        request.query,
        { requestId: request.id }
      );
      return {
        items: await hydrateConversations(page.items, request.id),
        pageInfo: page.pageInfo,
      };
    }
  );

  app.get(
    "/v1/conversations/:conversationId/messages",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Chat"],
        security: [{ bearerAuth: [] }],
        params: z.object({ conversationId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema,
        response: { 200: PaginatedMessagesResponseSchema },
      },
    },
    async (request) => {
      const page = await realtimeClient.listMessages(
        request.params.conversationId,
        { ...request.query, viewerId: request.authUser!.userId },
        { requestId: request.id }
      );
      return {
        items: await hydrateMessages(page.items, request.id),
        pageInfo: page.pageInfo,
      };
    }
  );

  app.post(
    "/v1/conversations/:conversationId/messages",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Chat"],
        security: [{ bearerAuth: [] }],
        params: z.object({ conversationId: z.string().uuid() }),
        body: SendMessageRequestSchema,
        response: { 201: MessageViewSchema },
      },
    },
    async (request, reply) => {
      const raw = await realtimeClient.sendMessage(
        request.params.conversationId,
        request.authUser!.userId,
        request.body,
        { requestId: request.id }
      );
      const [hydrated] = await hydrateMessages([raw], request.id);
      if (!hydrated) throw Errors.notFound("Message");
      return reply.status(201).send(hydrated);
    }
  );

  app.post(
    "/v1/conversations/:conversationId/read",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Chat"],
        security: [{ bearerAuth: [] }],
        params: z.object({ conversationId: z.string().uuid() }),
        body: MarkReadRequestSchema,
        response: {
          200: z.object({
            lastReadAt: z.string(),
            lastReadMessageId: z.string().uuid().nullable(),
          }),
        },
      },
    },
    async (request) =>
      realtimeClient.markConversationRead(
        request.params.conversationId,
        request.authUser!.userId,
        request.body.lastReadMessageId,
        { requestId: request.id }
      )
  );
}