import { z } from "zod";
import {
  CursorPaginationQuerySchema,
  FeedIdsResponseSchema,
  PaginatedRawPostsResponseSchema,
  PostKindSchema,
  SearchResponseSchema,
} from "@insta/contracts";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import {
  getExploreFeed,
  searchDiscovery,
} from "../services/discovery.service.js";
import {
  getHomeFeedIds,
  syncFollowInFeed,
} from "../services/feed.service.js";

export async function feedRoutes(app: TypedFastifyInstance) {
  app.get(
    "/internal/feed/home/:viewerId",
    {
      schema: {
        params: z.object({ viewerId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema,
        response: { 200: FeedIdsResponseSchema },
      },
    },
    async (request) =>
      getHomeFeedIds({
        viewerId: request.params.viewerId,
        limit: request.query.limit,
        cursor: request.query.cursor,
        requestId: request.id,
      })
  );

  app.post(
    "/internal/feed/sync-follow",
    {
      schema: {
        body: z.object({
          viewerId: z.string().uuid(),
          targetId: z.string().uuid(),
          action: z.enum(["follow", "unfollow"]),
        }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await syncFollowInFeed(
        request.body.viewerId,
        request.body.targetId,
        request.body.action,
        request.id
      );
      return reply.status(204).send(null);
    }
  );

  app.get(
    "/internal/explore",
    {
      schema: {
        querystring: CursorPaginationQuerySchema.extend({
          kind: PostKindSchema.optional(),
          viewerId: z.string().uuid().optional(),
        }),
        response: { 200: PaginatedRawPostsResponseSchema },
      },
    },
    async (request) =>
      getExploreFeed({
        kind: request.query.kind,
        limit: request.query.limit,
        cursor: request.query.cursor,
        viewerId: request.query.viewerId,
        requestId: request.id,
      })
  );

  app.get(
    "/internal/search",
    {
      schema: {
        querystring: z.object({
          q: z.string().min(1).max(64),
          limit: z.coerce.number().int().min(1).max(30).default(15),
          viewerId: z.string().uuid().optional(),
        }),
        response: { 200: SearchResponseSchema },
      },
    },
    async (request) =>
      searchDiscovery({
        q: request.query.q,
        limit: request.query.limit,
        viewerId: request.query.viewerId,
        requestId: request.id,
      })
  );
}