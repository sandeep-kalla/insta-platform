import { z } from "zod";
import {
  InitMediaUploadRequestSchema,
  InitMediaUploadResponseSchema,
  MediaAssetSchema,
  MediaProcessingResultSchema,
} from "@insta/contracts";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import {
  completeMediaUpload,
  getMediaAsset,
  initMediaUpload,
  recordMediaProcessingResult,
} from "../services/media.service.js";

export async function mediaRoutes(app: TypedFastifyInstance) {
  app.post(
    "/internal/media/presign",
    {
      schema: {
        body: InitMediaUploadRequestSchema.extend({
          ownerId: z.string().uuid(),
        }),
        response: { 201: InitMediaUploadResponseSchema },
      },
    },
    async (request, reply) => {
      const { ownerId, ...input } = request.body;
      const result = await initMediaUpload(ownerId, input);
      return reply.status(201).send(result);
    }
  );

  app.post(
    "/internal/media/:mediaId/complete",
    {
      schema: {
        params: z.object({ mediaId: z.string().uuid() }),
        body: z.object({ ownerId: z.string().uuid() }),
        response: { 200: MediaAssetSchema },
      },
    },
    async (request) =>
      completeMediaUpload(request.body.ownerId, request.params.mediaId)
  );

  app.get(
    "/internal/media/:mediaId",
    {
      schema: {
        params: z.object({ mediaId: z.string().uuid() }),
        querystring: z.object({ ownerId: z.string().uuid().optional() }),
        response: { 200: MediaAssetSchema },
      },
    },
    async (request) =>
      getMediaAsset(request.params.mediaId, request.query.ownerId)
  );

  // Called exclusively by apps/media-worker when processing finishes or fails
  app.patch(
    "/internal/media/:mediaId/processing-result",
    {
      schema: {
        params: z.object({ mediaId: z.string().uuid() }),
        body: MediaProcessingResultSchema,
        response: { 200: MediaAssetSchema },
      },
    },
    async (request) =>
      recordMediaProcessingResult(request.params.mediaId, request.body)
  );
}