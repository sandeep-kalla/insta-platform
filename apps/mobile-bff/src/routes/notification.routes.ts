import { z } from "zod";
import {
  CursorPaginationQuerySchema,
  PaginatedNotificationsResponseSchema,
  RegisterDeviceTokenRequestSchema,
  UnreadCountsSchema,
  UnregisterDeviceTokenRequestSchema,
} from "@insta/contracts";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import { hydrateNotifications } from "../lib/hydrate.js";
import { realtimeClient } from "../lib/realtime-client.js";
import { requireAuth } from "../plugins/auth.js";

export async function notificationRoutes(app: TypedFastifyInstance) {
  app.get(
    "/v1/notifications",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Notifications"],
        security: [{ bearerAuth: [] }],
        querystring: CursorPaginationQuerySchema,
        response: { 200: PaginatedNotificationsResponseSchema },
      },
    },
    async (request) => {
      const page = await realtimeClient.listNotifications(
        request.authUser!.userId,
        request.query,
        { requestId: request.id }
      );
      return {
        items: await hydrateNotifications(page.items, request.id),
        pageInfo: page.pageInfo,
      };
    }
  );

  app.post(
    "/v1/notifications/read-all",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Notifications"],
        security: [{ bearerAuth: [] }],
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await realtimeClient.markAllNotificationsRead(request.authUser!.userId, {
        requestId: request.id,
      });
      return reply.status(204).send(null);
    }
  );

  app.get(
    "/v1/me/unread-counts",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Notifications"],
        security: [{ bearerAuth: [] }],
        response: { 200: UnreadCountsSchema },
      },
    },
    async (request) =>
      realtimeClient.getUnreadCounts(request.authUser!.userId, {
        requestId: request.id,
      })
  );

  app.post(
    "/v1/devices/push-token",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Notifications"],
        security: [{ bearerAuth: [] }],
        body: RegisterDeviceTokenRequestSchema,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await realtimeClient.registerDeviceToken(
        request.authUser!.userId,
        request.body,
        { requestId: request.id }
      );
      return reply.status(204).send(null);
    }
  );

  app.delete(
    "/v1/devices/push-token",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Notifications"],
        security: [{ bearerAuth: [] }],
        body: UnregisterDeviceTokenRequestSchema,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await realtimeClient.unregisterDeviceToken(
        request.authUser!.userId,
        request.body.token,
        { requestId: request.id }
      );
      return reply.status(204).send(null);
    }
  );
}