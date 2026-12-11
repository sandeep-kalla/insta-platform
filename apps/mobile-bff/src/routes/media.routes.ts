import { z } from "zod";
import {
  InitMediaUploadRequestSchema,
  InitMediaUploadResponseSchema,
  MediaAssetSchema,
} from "@insta/contracts";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import { contentClient } from "../lib/content-client.js";
import { requireAuth } from "../plugins/auth.js";

export async function mediaRoutes(app: TypedFastifyInstance) {
  app.post(
    "/v1/media/presign",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Media"],
        security: [{ bearerAuth: [] }],
        body: InitMediaUploadRequestSchema,
        response: { 201: InitMediaUploadResponseSchema },
      },
    },
    async (request, reply) => {
      const result = await contentClient.presignUpload(
        request.authUser!.userId,
        request.body,
        { requestId: request.id }
      );
      return reply.status(201).send(result);
    }
  );

  app.post(
    "/v1/media/:mediaId/complete",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Media"],
        security: [{ bearerAuth: [] }],
        params: z.object({ mediaId: z.string().uuid() }),
        response: { 200: MediaAssetSchema },
      },
    },
    async (request) =>
      contentClient.completeUpload(
        request.authUser!.userId,
        request.params.mediaId,
        { requestId: request.id }
      )
  );

  app.get(
    "/v1/media/:mediaId",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Media"],
        security: [{ bearerAuth: [] }],
        params: z.object({ mediaId: z.string().uuid() }),
        response: { 200: MediaAssetSchema },
      },
    },
    async (request) =>
      contentClient.getMedia(
        request.params.mediaId,
        { requestId: request.id },
        request.authUser!.userId
      )
  );
}