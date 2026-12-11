import { z } from "zod";
import {
  MeProfileSchema,
  UpdateProfileRequestSchema,
  UserProfileSchema,
  UserSummarySchema,
} from "@insta/contracts";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import {
  adjustUserPostsCount,
  getUserByHandle,
  getUserById,
  getUserSummariesByIds,
  updateUserAvatar,
  updateUserProfile,
} from "../services/user.service.js";

export async function userRoutes(app: TypedFastifyInstance) {
  app.get(
    "/internal/users/:userId",
    {
      schema: {
        params: z.object({ userId: z.string().uuid() }),
        response: { 200: MeProfileSchema },
      },
    },
    async (request) => getUserById(request.params.userId)
  );

  app.patch(
    "/internal/users/:userId",
    {
      schema: {
        params: z.object({ userId: z.string().uuid() }),
        body: UpdateProfileRequestSchema,
        response: { 200: MeProfileSchema },
      },
    },
    async (request) => updateUserProfile(request.params.userId, request.body)
  );

  app.get(
    "/internal/users/by-handle/:handle",
    {
      schema: {
        params: z.object({ handle: z.string().min(1) }),
        response: { 200: UserProfileSchema },
      },
    },
    async (request) => getUserByHandle(request.params.handle)
  );

  app.patch(
    "/internal/users/:userId/avatar",
    {
      schema: {
        params: z.object({ userId: z.string().uuid() }),
        body: z.object({ avatarUrl: z.string().url() }),
        response: { 200: MeProfileSchema },
      },
    },
    async (request) =>
      updateUserAvatar(request.params.userId, request.body.avatarUrl)
  );

  app.post(
    "/internal/users/batch",
    {
      schema: {
        body: z.object({ userIds: z.array(z.string().uuid()).max(100) }),
        response: { 200: z.object({ users: z.array(UserSummarySchema) }) },
      },
    },
    async (request) => ({
      users: await getUserSummariesByIds(request.body.userIds),
    })
  );

  app.post(
    "/internal/users/:userId/posts-count",
    {
      schema: {
        params: z.object({ userId: z.string().uuid() }),
        body: z.object({ delta: z.union([z.literal(1), z.literal(-1)]) }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await adjustUserPostsCount(request.params.userId, request.body.delta);
      return reply.status(204).send(null);
    }
  );
}