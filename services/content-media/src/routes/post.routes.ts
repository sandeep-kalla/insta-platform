import { z } from "zod";
import {
  CreatePostRequestSchema,
  CursorPaginationQuerySchema,
  HashtagSearchItemSchema,
  PaginatedRawPostsResponseSchema,
  PostKindSchema,
  RawPostSchema,
  ToggleBookmarkResponseSchema,
  ToggleReactionResponseSchema,
} from "@insta/contracts";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import {
  bookmarkPost,
  createPost,
  deletePost,
  getPostById,
  getPostsByIds,
  getRecentPostRefsByAuthors,
  likePost,
  listExplorePosts,
  listPostsByHashtag,
  listSavedPosts,
  listUserPosts,
  searchHashtags,
  unbookmarkPost,
  unlikePost,
} from "../services/post.service.js";

export async function postRoutes(app: TypedFastifyInstance) {
  app.post(
    "/internal/posts",
    {
      schema: {
        body: CreatePostRequestSchema.extend({ authorId: z.string().uuid() }),
        response: { 201: RawPostSchema },
      },
    },
    async (request, reply) => {
      const { authorId, ...input } = request.body;
      const post = await createPost(authorId, input);
      return reply.status(201).send(post);
    }
  );

  app.post(
    "/internal/posts/batch",
    {
      schema: {
        body: z.object({
          postIds: z.array(z.string().uuid()).max(50),
          viewerId: z.string().uuid().optional(),
        }),
        response: { 200: z.object({ items: z.array(RawPostSchema) }) },
      },
    },
    async (request) => ({
      items: await getPostsByIds(request.body.postIds, request.body.viewerId),
    })
  );

  app.get(
    "/internal/posts/:postId",
    {
      schema: {
        params: z.object({ postId: z.string().uuid() }),
        querystring: z.object({ viewerId: z.string().uuid().optional() }),
        response: { 200: RawPostSchema },
      },
    },
    async (request) =>
      getPostById(request.params.postId, request.query.viewerId)
  );

  app.delete(
    "/internal/posts/:postId",
    {
      schema: {
        params: z.object({ postId: z.string().uuid() }),
        body: z.object({ authorId: z.string().uuid() }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await deletePost(request.body.authorId, request.params.postId);
      return reply.status(204).send(null);
    }
  );

  app.get(
    "/internal/users/:authorId/posts",
    {
      schema: {
        params: z.object({ authorId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema.extend({
          kind: PostKindSchema.optional(),
          viewerId: z.string().uuid().optional(),
        }),
        response: { 200: PaginatedRawPostsResponseSchema },
      },
    },
    async (request) =>
      listUserPosts({
        authorId: request.params.authorId,
        kind: request.query.kind,
        limit: request.query.limit,
        cursor: request.query.cursor,
        viewerId: request.query.viewerId,
      })
  );

  app.get(
    "/internal/hashtags/:tag/posts",
    {
      schema: {
        params: z.object({ tag: z.string().min(1).max(64) }),
        querystring: CursorPaginationQuerySchema.extend({
          viewerId: z.string().uuid().optional(),
        }),
        response: { 200: PaginatedRawPostsResponseSchema },
      },
    },
    async (request) =>
      listPostsByHashtag({
        tag: request.params.tag,
        limit: request.query.limit,
        cursor: request.query.cursor,
        viewerId: request.query.viewerId,
      })
  );

  app.get(
    "/internal/bookmarks/:viewerId",
    {
      schema: {
        params: z.object({ viewerId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema,
        response: { 200: PaginatedRawPostsResponseSchema },
      },
    },
    async (request) =>
      listSavedPosts({
        viewerId: request.params.viewerId,
        limit: request.query.limit,
        cursor: request.query.cursor,
      })
  );

  app.post(
    "/internal/posts/:postId/like",
    {
      schema: {
        params: z.object({ postId: z.string().uuid() }),
        body: z.object({ userId: z.string().uuid() }),
        response: { 200: ToggleReactionResponseSchema },
      },
    },
    async (request) => likePost(request.body.userId, request.params.postId)
  );

  app.delete(
    "/internal/posts/:postId/like",
    {
      schema: {
        params: z.object({ postId: z.string().uuid() }),
        body: z.object({ userId: z.string().uuid() }),
        response: { 200: ToggleReactionResponseSchema },
      },
    },
    async (request) => unlikePost(request.body.userId, request.params.postId)
  );

  app.post(
    "/internal/posts/:postId/bookmark",
    {
      schema: {
        params: z.object({ postId: z.string().uuid() }),
        body: z.object({ userId: z.string().uuid() }),
        response: { 200: ToggleBookmarkResponseSchema },
      },
    },
    async (request) => bookmarkPost(request.body.userId, request.params.postId)
  );

  app.delete(
    "/internal/posts/:postId/bookmark",
    {
      schema: {
        params: z.object({ postId: z.string().uuid() }),
        body: z.object({ userId: z.string().uuid() }),
        response: { 200: ToggleBookmarkResponseSchema },
      },
    },
    async (request) =>
      unbookmarkPost(request.body.userId, request.params.postId)
  );

  app.post(
    "/internal/posts/refs-by-authors",
    {
      schema: {
        body: z.object({
          authorIds: z.array(z.string().uuid()).max(500),
          limit: z.coerce.number().int().min(1).max(300).default(100),
        }),
        response: {
          200: z.object({
            items: z.array(
              z.object({
                id: z.string().uuid(),
                authorId: z.string().uuid(),
                createdAt: z.string(),
              })
            ),
          }),
        },
      },
    },
    async (request) => ({
      items: await getRecentPostRefsByAuthors(
        request.body.authorIds,
        request.body.limit
      ),
    })
  );

  app.get(
    "/internal/posts/explore",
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
      listExplorePosts({
        kind: request.query.kind,
        limit: request.query.limit,
        cursor: request.query.cursor,
        viewerId: request.query.viewerId,
      })
  );

  app.get(
    "/internal/hashtags/search",
    {
      schema: {
        querystring: z.object({
          q: z.string().min(1).max(64),
          limit: z.coerce.number().int().min(1).max(30).default(15),
        }),
        response: {
          200: z.object({ hashtags: z.array(HashtagSearchItemSchema) }),
        },
      },
    },
    async (request) => ({
      hashtags: await searchHashtags(request.query.q, request.query.limit),
    })
  );
}