import { z } from "zod";
import {
  CreateStoryRequestSchema,
  CursorPaginationQuerySchema,
  PaginatedRawStoryViewersResponseSchema,
  RawStorySchema,
} from "@insta/contracts";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import {
  createStory,
  deleteStory,
  getActiveStoriesByAuthors,
  getStoryAuthor,
  listStoryViewers,
  recordStoryView,
} from "../services/story.service.js";

export async function storyRoutes(app: TypedFastifyInstance) {
  app.post(
    "/internal/stories",
    {
      schema: {
        body: CreateStoryRequestSchema.extend({ authorId: z.string().uuid() }),
        response: { 201: RawStorySchema },
      },
    },
    async (request, reply) => {
      const { authorId, ...input } = request.body;
      const story = await createStory(authorId, input);
      return reply.status(201).send(story);
    }
  );

  app.post(
    "/internal/stories/active-by-authors",
    {
      schema: {
        body: z.object({
          authorIds: z.array(z.string().uuid()).max(200),
          viewerId: z.string().uuid().optional(),
        }),
        response: { 200: z.object({ items: z.array(RawStorySchema) }) },
      },
    },
    async (request) => ({
      items: await getActiveStoriesByAuthors(
        request.body.authorIds,
        request.body.viewerId
      ),
    })
  );

  app.get(
    "/internal/stories/:storyId/meta",
    {
      schema: {
        params: z.object({ storyId: z.string().uuid() }),
        response: {
          200: z.object({
            authorId: z.string().uuid(),
            expired: z.boolean(),
          }),
        },
      },
    },
    async (request) => getStoryAuthor(request.params.storyId)
  );

  app.post(
    "/internal/stories/:storyId/view",
    {
      schema: {
        params: z.object({ storyId: z.string().uuid() }),
        body: z.object({ viewerId: z.string().uuid() }),
        response: { 200: z.object({ viewsCount: z.number().int() }) },
      },
    },
    async (request) =>
      recordStoryView(request.params.storyId, request.body.viewerId)
  );

  app.get(
    "/internal/stories/:storyId/viewers",
    {
      schema: {
        params: z.object({ storyId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema.extend({
          ownerId: z.string().uuid(),
        }),
        response: { 200: PaginatedRawStoryViewersResponseSchema },
      },
    },
    async (request) =>
      listStoryViewers({
        storyId: request.params.storyId,
        ownerId: request.query.ownerId,
        limit: request.query.limit,
        cursor: request.query.cursor,
      })
  );

  app.delete(
    "/internal/stories/:storyId",
    {
      schema: {
        params: z.object({ storyId: z.string().uuid() }),
        body: z.object({ ownerId: z.string().uuid() }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await deleteStory(request.body.ownerId, request.params.storyId);
      return reply.status(204).send(null);
    }
  );
}