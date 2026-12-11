import { z } from "zod";
import {
  CursorPaginationQuerySchema,
  FollowActionResponseSchema,
  PaginatedFollowRequestsResponseSchema,
  PaginatedUsersResponseSchema,
  ProfileViewSchema,
  UserSummarySchema,
} from "@insta/contracts";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import {
  blockUser,
  canViewerAccessUser,
  followUser,
  getBlockedUserIds,
  getFollowerIdsForFanout,
  getFollowingPartition,
  getProfileViewByHandle,
  listFollowers,
  listFollowing,
  listFollowRequests,
  respondToFollowRequest,
  searchUsers,
  unblockUser,
  unfollowUser,
} from "../services/social.service.js";

export async function socialRoutes(app: TypedFastifyInstance) {
  app.get(
    "/internal/profiles/by-handle/:handle",
    {
      schema: {
        params: z.object({ handle: z.string().min(1) }),
        querystring: z.object({ viewerId: z.string().uuid().optional() }),
        response: { 200: ProfileViewSchema },
      },
    },
    async (request) =>
      getProfileViewByHandle(request.params.handle, request.query.viewerId)
  );

  app.post(
    "/internal/social/follow",
    {
      schema: {
        body: z.object({
          viewerId: z.string().uuid(),
          targetId: z.string().uuid(),
        }),
        response: { 200: FollowActionResponseSchema },
      },
    },
    async (request) =>
      followUser(request.body.viewerId, request.body.targetId)
  );

  app.post(
    "/internal/social/unfollow",
    {
      schema: {
        body: z.object({
          viewerId: z.string().uuid(),
          targetId: z.string().uuid(),
        }),
        response: { 200: FollowActionResponseSchema },
      },
    },
    async (request) =>
      unfollowUser(request.body.viewerId, request.body.targetId)
  );

  app.get(
    "/internal/social/follow-requests/:viewerId",
    {
      schema: {
        params: z.object({ viewerId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema,
        response: { 200: PaginatedFollowRequestsResponseSchema },
      },
    },
    async (request) =>
      listFollowRequests(
        request.params.viewerId,
        request.query.limit,
        request.query.cursor
      )
  );

  app.post(
    "/internal/social/follow-requests/respond",
    {
      schema: {
        body: z.object({
          viewerId: z.string().uuid(),
          requesterId: z.string().uuid(),
          action: z.enum(["accept", "reject"]),
        }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await respondToFollowRequest(
        request.body.viewerId,
        request.body.requesterId,
        request.body.action
      );
      return reply.status(204).send(null);
    }
  );

  app.post(
    "/internal/social/block",
    {
      schema: {
        body: z.object({
          viewerId: z.string().uuid(),
          targetId: z.string().uuid(),
        }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await blockUser(request.body.viewerId, request.body.targetId);
      return reply.status(204).send(null);
    }
  );

  app.post(
    "/internal/social/unblock",
    {
      schema: {
        body: z.object({
          viewerId: z.string().uuid(),
          targetId: z.string().uuid(),
        }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await unblockUser(request.body.viewerId, request.body.targetId);
      return reply.status(204).send(null);
    }
  );

  app.get(
    "/internal/social/users/:targetId/followers",
    {
      schema: {
        params: z.object({ targetId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema.extend({
          viewerId: z.string().uuid().optional(),
        }),
        response: { 200: PaginatedUsersResponseSchema },
      },
    },
    async (request) =>
      listFollowers(
        request.params.targetId,
        request.query.limit,
        request.query.cursor,
        request.query.viewerId
      )
  );

  app.get(
    "/internal/social/users/:targetId/following",
    {
      schema: {
        params: z.object({ targetId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema.extend({
          viewerId: z.string().uuid().optional(),
        }),
        response: { 200: PaginatedUsersResponseSchema },
      },
    },
    async (request) =>
      listFollowing(
        request.params.targetId,
        request.query.limit,
        request.query.cursor,
        request.query.viewerId
      )
  );

  app.post(
    "/internal/social/can-view",
    {
      schema: {
        body: z.object({
          targetId: z.string().uuid(),
          viewerId: z.string().uuid().optional(),
        }),
        response: {
          200: z.object({
            allowed: z.boolean(),
            reason: z.enum(["not_found", "blocked", "private"]).optional(),
          }),
        },
      },
    },
    async (request) =>
      canViewerAccessUser(request.body.targetId, request.body.viewerId)
  );

  app.get(
    "/internal/social/users/:targetId/follower-ids",
    {
      schema: {
        params: z.object({ targetId: z.string().uuid() }),
        response: {
          200: z.object({
            isCelebrity: z.boolean(),
            followerIds: z.array(z.string().uuid()),
          }),
        },
      },
    },
    async (request) => getFollowerIdsForFanout(request.params.targetId)
  );

  app.get(
    "/internal/social/users/:viewerId/following-ids",
    {
      schema: {
        params: z.object({ viewerId: z.string().uuid() }),
        response: {
          200: z.object({
            followingIds: z.array(z.string().uuid()),
            celebrityFollowingIds: z.array(z.string().uuid()),
          }),
        },
      },
    },
    async (request) => getFollowingPartition(request.params.viewerId)
  );

  app.get(
    "/internal/social/users/:viewerId/blocked-ids",
    {
      schema: {
        params: z.object({ viewerId: z.string().uuid() }),
        response: {
          200: z.object({ blockedIds: z.array(z.string().uuid()) }),
        },
      },
    },
    async (request) => ({
      blockedIds: await getBlockedUserIds(request.params.viewerId),
    })
  );

  app.get(
    "/internal/users/search",
    {
      schema: {
        querystring: z.object({
          q: z.string().min(1).max(64),
          limit: z.coerce.number().int().min(1).max(30).default(15),
          viewerId: z.string().uuid().optional(),
        }),
        response: { 200: z.object({ users: z.array(UserSummarySchema) }) },
      },
    },
    async (request) => ({
      users: await searchUsers(
        request.query.q,
        request.query.limit,
        request.query.viewerId
      ),
    })
  );
}