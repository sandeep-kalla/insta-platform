import { z } from "zod";
import {
  CreateStoryRequestSchema,
  CursorPaginationQuerySchema,
  PaginatedStoryViewersResponseSchema,
  StoryViewSchema,
} from "@insta/contracts";
import { Errors } from "@insta/shared-errors";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import { contentClient } from "../lib/content-client.js";
import {
  assertCanViewTarget,
  hydrateStories,
  hydrateStoryViewers,
} from "../lib/hydrate.js";
import { optionalAuth, requireAuth } from "../plugins/auth.js";

export async function storyRoutes(app: TypedFastifyInstance) {
  app.post(
    "/v1/stories",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Stories"],
        security: [{ bearerAuth: [] }],
        body: CreateStoryRequestSchema,
        response: { 201: StoryViewSchema },
      },
    },
    async (request, reply) => {
      const raw = await contentClient.createStory(
        request.authUser!.userId,
        request.body,
        { requestId: request.id }
      );
      const [hydrated] = await hydrateStories([raw], request.id);
      if (!hydrated) throw Errors.notFound("Story");
      return reply.status(201).send(hydrated);
    }
  );

  app.get(
    "/v1/users/:userId/stories",
    {
      preHandler: [optionalAuth],
      schema: {
        tags: ["Stories"],
        params: z.object({ userId: z.string().uuid() }),
        response: { 200: z.object({ items: z.array(StoryViewSchema) }) },
      },
    },
    async (request) => {
      const viewerId = request.authUser?.userId;
      await assertCanViewTarget(request.params.userId, request.id, viewerId);

      const { items } = await contentClient.getActiveStoriesByAuthors(
        [request.params.userId],
        { requestId: request.id },
        viewerId
      );

      return { items: await hydrateStories(items, request.id) };
    }
  );

  app.post(
    "/v1/stories/:storyId/view",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Stories"],
        security: [{ bearerAuth: [] }],
        params: z.object({ storyId: z.string().uuid() }),
        response: { 200: z.object({ viewsCount: z.number().int() }) },
      },
    },
    async (request) => {
      const viewerId = request.authUser!.userId;
      const meta = { requestId: request.id };
      const storyMeta = await contentClient.getStoryMeta(
        request.params.storyId,
        meta
      );
      if (storyMeta.expired) throw Errors.notFound("Story");
      await assertCanViewTarget(storyMeta.authorId, request.id, viewerId);

      return contentClient.recordStoryView(
        request.params.storyId,
        viewerId,
        meta
      );
    }
  );

  app.get(
    "/v1/stories/:storyId/viewers",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Stories"],
        security: [{ bearerAuth: [] }],
        params: z.object({ storyId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema,
        response: { 200: PaginatedStoryViewersResponseSchema },
      },
    },
    async (request) => {
      const page = await contentClient.listStoryViewers(
        request.params.storyId,
        request.authUser!.userId,
        request.query,
        { requestId: request.id }
      );
      return {
        items: await hydrateStoryViewers(page.items, request.id),
        pageInfo: page.pageInfo,
      };
    }
  );

  app.delete(
    "/v1/stories/:storyId",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Stories"],
        security: [{ bearerAuth: [] }],
        params: z.object({ storyId: z.string().uuid() }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await contentClient.deleteStory(
        request.authUser!.userId,
        request.params.storyId,
        { requestId: request.id }
      );
      return reply.status(204).send(null);
    }
  );
}