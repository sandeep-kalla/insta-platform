import { z } from "zod";
import {
  CursorPaginationQuerySchema,
  FollowActionResponseSchema,
  PaginatedFollowRequestsResponseSchema,
  PaginatedUsersResponseSchema,
} from "@insta/contracts";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import { identityClient } from "../lib/identity-client.js";
import { optionalAuth, requireAuth } from "../plugins/auth.js";
import { feedClient } from "../lib/feed-client.js";

export async function socialRoutes(app: TypedFastifyInstance) {
  app.post(
    "/v1/users/:userId/follow",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Social"],
        security: [{ bearerAuth: [] }],
        params: z.object({ userId: z.string().uuid() }),
        response: { 200: FollowActionResponseSchema },
      },
    },
    async (request) => {
      const res = await identityClient.follow(
        request.authUser!.userId,
        request.params.userId,
        { requestId: request.id }
      );
      if (res.status === "following") {
        void feedClient
          .syncFollow(request.authUser!.userId, request.params.userId, "follow", {
            requestId: request.id,
          })
          .catch((err) => request.log.warn({ err }, "Feed follow sync failed"));
      }
      return res;
    }
  );

  app.delete(
    "/v1/users/:userId/follow",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Social"],
        security: [{ bearerAuth: [] }],
        params: z.object({ userId: z.string().uuid() }),
        response: { 200: FollowActionResponseSchema },
      },
    },
    async (request) => {
      const res = await identityClient.unfollow(
        request.authUser!.userId,
        request.params.userId,
        { requestId: request.id }
      );
      void feedClient
        .syncFollow(request.authUser!.userId, request.params.userId, "unfollow", {
          requestId: request.id,
        })
        .catch((err) => request.log.warn({ err }, "Feed unfollow sync failed"));
      return res;
    }
  );

  app.get(
    "/v1/me/follow-requests",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Social"],
        security: [{ bearerAuth: [] }],
        querystring: CursorPaginationQuerySchema,
        response: { 200: PaginatedFollowRequestsResponseSchema },
      },
    },
    async (request) =>
      identityClient.listFollowRequests(request.authUser!.userId, request.query, {
        requestId: request.id,
      })
  );

  app.post(
    "/v1/me/follow-requests/:requesterId/:action",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Social"],
        security: [{ bearerAuth: [] }],
        params: z.object({
          requesterId: z.string().uuid(),
          action: z.enum(["accept", "reject"]),
        }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await identityClient.respondFollowRequest(
        request.authUser!.userId,
        request.params.requesterId,
        request.params.action,
        { requestId: request.id }
      );
      if (request.params.action === "accept") {
        void feedClient
          .syncFollow(request.params.requesterId, request.authUser!.userId, "follow", {
            requestId: request.id,
          })
          .catch((err) => request.log.warn({ err }, "Feed accept sync failed"));
      }
      return reply.status(204).send(null);
    }
  );

  app.post(
    "/v1/users/:userId/block",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Social"],
        security: [{ bearerAuth: [] }],
        params: z.object({ userId: z.string().uuid() }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await identityClient.block(
        request.authUser!.userId,
        request.params.userId,
        { requestId: request.id }
      );
      void Promise.all([
        feedClient.syncFollow(request.authUser!.userId, request.params.userId, "unfollow", {
          requestId: request.id,
        }),
        feedClient.syncFollow(request.params.userId, request.authUser!.userId, "unfollow", {
          requestId: request.id,
        }),
      ]).catch((err) => request.log.warn({ err }, "Feed block sync failed"));
      return reply.status(204).send(null);
    }
  );

  app.delete(
    "/v1/users/:userId/block",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Social"],
        security: [{ bearerAuth: [] }],
        params: z.object({ userId: z.string().uuid() }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await identityClient.unblock(
        request.authUser!.userId,
        request.params.userId,
        { requestId: request.id }
      );
      return reply.status(204).send(null);
    }
  );

  app.get(
    "/v1/users/:userId/followers",
    {
      preHandler: [optionalAuth],
      schema: {
        tags: ["Social"],
        params: z.object({ userId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema,
        response: { 200: PaginatedUsersResponseSchema },
      },
    },
    async (request) =>
      identityClient.listFollowers(
        request.params.userId,
        { ...request.query, viewerId: request.authUser?.userId },
        { requestId: request.id }
      )
  );

  app.get(
    "/v1/users/:userId/following",
    {
      preHandler: [optionalAuth],
      schema: {
        tags: ["Social"],
        params: z.object({ userId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema,
        response: { 200: PaginatedUsersResponseSchema },
      },
    },
    async (request) =>
      identityClient.listFollowing(
        request.params.userId,
        { ...request.query, viewerId: request.authUser?.userId },
        { requestId: request.id }
      )
  );
}