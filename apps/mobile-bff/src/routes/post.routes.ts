import { z } from "zod";
import {
  CommentViewSchema,
  CreateCommentRequestSchema,
  CreatePostRequestSchema,
  CursorPaginationQuerySchema,
  PaginatedCommentsResponseSchema,
  PaginatedPostsResponseSchema,
  PostKindSchema,
  PostViewSchema,
  ToggleBookmarkResponseSchema,
  ToggleReactionResponseSchema,
} from "@insta/contracts";
import { Errors } from "@insta/shared-errors";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import { contentClient } from "../lib/content-client.js";
import {
  assertCanViewTarget,
  hydrateComments,
  hydratePosts,
} from "../lib/hydrate.js";
import { identityClient } from "../lib/identity-client.js";
import { optionalAuth, requireAuth } from "../plugins/auth.js";

export async function postRoutes(app: TypedFastifyInstance) {
  app.post(
    "/v1/posts",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Posts"],
        security: [{ bearerAuth: [] }],
        body: CreatePostRequestSchema,
        response: { 201: PostViewSchema },
      },
    },
    async (request, reply) => {
      const userId = request.authUser!.userId;
      const meta = { requestId: request.id };

      const raw = await contentClient.createPost(userId, request.body, meta);
      await identityClient.adjustPostsCount(userId, 1, meta).catch((err) => {
        request.log.warn({ err, userId }, "Failed to increment postsCount");
      });

      const [hydrated] = await hydratePosts([raw], request.id);
      if (!hydrated) throw Errors.notFound("Post");
      return reply.status(201).send(hydrated);
    }
  );

  app.get(
    "/v1/posts/:postId",
    {
      preHandler: [optionalAuth],
      schema: {
        tags: ["Posts"],
        params: z.object({ postId: z.string().uuid() }),
        response: { 200: PostViewSchema },
      },
    },
    async (request) => {
      const viewerId = request.authUser?.userId;
      const raw = await contentClient.getPost(
        request.params.postId,
        { requestId: request.id },
        viewerId
      );

      await assertCanViewTarget(raw.authorId, request.id, viewerId);

      const [hydrated] = await hydratePosts([raw], request.id);
      if (!hydrated) throw Errors.notFound("Post");
      return hydrated;
    }
  );

  app.delete(
    "/v1/posts/:postId",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Posts"],
        security: [{ bearerAuth: [] }],
        params: z.object({ postId: z.string().uuid() }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const userId = request.authUser!.userId;
      const meta = { requestId: request.id };
      await contentClient.deletePost(userId, request.params.postId, meta);
      await identityClient.adjustPostsCount(userId, -1, meta).catch((err) => {
        request.log.warn({ err, userId }, "Failed to decrement postsCount");
      });
      return reply.status(204).send(null);
    }
  );

  app.get(
    "/v1/users/:userId/posts",
    {
      preHandler: [optionalAuth],
      schema: {
        tags: ["Posts"],
        params: z.object({ userId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema.extend({
          kind: PostKindSchema.optional(),
        }),
        response: { 200: PaginatedPostsResponseSchema },
      },
    },
    async (request) => {
      const viewerId = request.authUser?.userId;
      await assertCanViewTarget(request.params.userId, request.id, viewerId);

      const page = await contentClient.listUserPosts(
        request.params.userId,
        { ...request.query, viewerId },
        { requestId: request.id }
      );

      return {
        items: await hydratePosts(page.items, request.id),
        pageInfo: page.pageInfo,
      };
    }
  );

  app.get(
    "/v1/hashtags/:tag/posts",
    {
      preHandler: [optionalAuth],
      schema: {
        tags: ["Posts"],
        params: z.object({ tag: z.string().min(1).max(64) }),
        querystring: CursorPaginationQuerySchema,
        response: { 200: PaginatedPostsResponseSchema },
      },
    },
    async (request) => {
      const viewerId = request.authUser?.userId;
      const page = await contentClient.listHashtagPosts(
        request.params.tag,
        { ...request.query, viewerId },
        { requestId: request.id }
      );

      // Filter out private accounts on public hashtag discovery
      const hydrated = await hydratePosts(page.items, request.id);
      const visible = hydrated.filter(
        (p) => !p.author.isPrivate || p.author.id === viewerId
      );

      return {
        items: visible,
        pageInfo: page.pageInfo,
      };
    }
  );

  app.get(
    "/v1/me/bookmarks",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Posts"],
        security: [{ bearerAuth: [] }],
        querystring: CursorPaginationQuerySchema,
        response: { 200: PaginatedPostsResponseSchema },
      },
    },
    async (request) => {
      const page = await contentClient.listSavedPosts(
        request.authUser!.userId,
        request.query,
        { requestId: request.id }
      );
      return {
        items: await hydratePosts(page.items, request.id),
        pageInfo: page.pageInfo,
      };
    }
  );

  app.post(
    "/v1/posts/:postId/like",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Posts"],
        security: [{ bearerAuth: [] }],
        params: z.object({ postId: z.string().uuid() }),
        response: { 200: ToggleReactionResponseSchema },
      },
    },
    async (request) => {
      const viewerId = request.authUser!.userId;
      const raw = await contentClient.getPost(
        request.params.postId,
        { requestId: request.id },
        viewerId
      );
      await assertCanViewTarget(raw.authorId, request.id, viewerId);
      return contentClient.likePost(viewerId, request.params.postId, {
        requestId: request.id,
      });
    }
  );

  app.delete(
    "/v1/posts/:postId/like",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Posts"],
        security: [{ bearerAuth: [] }],
        params: z.object({ postId: z.string().uuid() }),
        response: { 200: ToggleReactionResponseSchema },
      },
    },
    async (request) =>
      contentClient.unlikePost(
        request.authUser!.userId,
        request.params.postId,
        { requestId: request.id }
      )
  );

  app.post(
    "/v1/posts/:postId/bookmark",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Posts"],
        security: [{ bearerAuth: [] }],
        params: z.object({ postId: z.string().uuid() }),
        response: { 200: ToggleBookmarkResponseSchema },
      },
    },
    async (request) => {
      const viewerId = request.authUser!.userId;
      const raw = await contentClient.getPost(
        request.params.postId,
        { requestId: request.id },
        viewerId
      );
      await assertCanViewTarget(raw.authorId, request.id, viewerId);
      return contentClient.bookmarkPost(viewerId, request.params.postId, {
        requestId: request.id,
      });
    }
  );

  app.delete(
    "/v1/posts/:postId/bookmark",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Posts"],
        security: [{ bearerAuth: [] }],
        params: z.object({ postId: z.string().uuid() }),
        response: { 200: ToggleBookmarkResponseSchema },
      },
    },
    async (request) =>
      contentClient.unbookmarkPost(
        request.authUser!.userId,
        request.params.postId,
        { requestId: request.id }
      )
  );

  app.post(
    "/v1/posts/:postId/comments",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Comments"],
        security: [{ bearerAuth: [] }],
        params: z.object({ postId: z.string().uuid() }),
        body: CreateCommentRequestSchema,
        response: { 201: CommentViewSchema },
      },
    },
    async (request, reply) => {
      const viewerId = request.authUser!.userId;
      const meta = { requestId: request.id };
      const post = await contentClient.getPost(
        request.params.postId,
        meta,
        viewerId
      );
      await assertCanViewTarget(post.authorId, request.id, viewerId);

      const raw = await contentClient.createComment(
        viewerId,
        request.params.postId,
        request.body,
        meta
      );
      const [hydrated] = await hydrateComments([raw], request.id);
      if (!hydrated) throw Errors.notFound("Comment");
      return reply.status(201).send(hydrated);
    }
  );

  app.get(
    "/v1/posts/:postId/comments",
    {
      preHandler: [optionalAuth],
      schema: {
        tags: ["Comments"],
        params: z.object({ postId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema.extend({
          parentCommentId: z.string().uuid().optional(),
        }),
        response: { 200: PaginatedCommentsResponseSchema },
      },
    },
    async (request) => {
      const viewerId = request.authUser?.userId;
      const meta = { requestId: request.id };
      const post = await contentClient.getPost(
        request.params.postId,
        meta,
        viewerId
      );
      await assertCanViewTarget(post.authorId, request.id, viewerId);

      const page = await contentClient.listComments(
        request.params.postId,
        request.query,
        meta
      );
      return {
        items: await hydrateComments(page.items, request.id),
        pageInfo: page.pageInfo,
      };
    }
  );

  app.delete(
    "/v1/comments/:commentId",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Comments"],
        security: [{ bearerAuth: [] }],
        params: z.object({ commentId: z.string().uuid() }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await contentClient.deleteComment(
        request.authUser!.userId,
        request.params.commentId,
        { requestId: request.id }
      );
      return reply.status(204).send(null);
    }
  );
}