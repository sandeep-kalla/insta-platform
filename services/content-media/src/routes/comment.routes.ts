import { z } from "zod";
import {
  CreateCommentRequestSchema,
  CursorPaginationQuerySchema,
  PaginatedRawCommentsResponseSchema,
  RawCommentSchema,
} from "@insta/contracts";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import {
  createComment,
  deleteComment,
  listComments,
} from "../services/comment.service.js";

export async function commentRoutes(app: TypedFastifyInstance) {
  app.post(
    "/internal/posts/:postId/comments",
    {
      schema: {
        params: z.object({ postId: z.string().uuid() }),
        body: CreateCommentRequestSchema.extend({
          authorId: z.string().uuid(),
        }),
        response: { 201: RawCommentSchema },
      },
    },
    async (request, reply) => {
      const { authorId, ...input } = request.body;
      const comment = await createComment(
        authorId,
        request.params.postId,
        input
      );
      return reply.status(201).send(comment);
    }
  );

  app.get(
    "/internal/posts/:postId/comments",
    {
      schema: {
        params: z.object({ postId: z.string().uuid() }),
        querystring: CursorPaginationQuerySchema.extend({
          parentCommentId: z.string().uuid().optional(),
        }),
        response: { 200: PaginatedRawCommentsResponseSchema },
      },
    },
    async (request) =>
      listComments({
        postId: request.params.postId,
        parentCommentId: request.query.parentCommentId,
        limit: request.query.limit,
        cursor: request.query.cursor,
      })
  );

  app.delete(
    "/internal/comments/:commentId",
    {
      schema: {
        params: z.object({ commentId: z.string().uuid() }),
        body: z.object({ actorId: z.string().uuid() }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await deleteComment(request.body.actorId, request.params.commentId);
      return reply.status(204).send(null);
    }
  );
}