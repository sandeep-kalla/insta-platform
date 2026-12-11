import { z } from "zod";
import {
  HandleSchema,
  MeProfileSchema,
  ProfileViewSchema,
  SetAvatarRequestSchema,
  UpdateProfileRequestSchema,
} from "@insta/contracts";
import { Errors } from "@insta/shared-errors";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import { contentClient } from "../lib/content-client.js";
import { identityClient } from "../lib/identity-client.js";
import { optionalAuth, requireAuth } from "../plugins/auth.js";

export async function userRoutes(app: TypedFastifyInstance) {
  app.get(
    "/v1/me",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Profile"],
        security: [{ bearerAuth: [] }],
        response: { 200: MeProfileSchema },
      },
    },
    async (request) =>
      identityClient.getMe(request.authUser!.userId, { requestId: request.id })
  );

  app.patch(
    "/v1/me",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Profile"],
        security: [{ bearerAuth: [] }],
        body: UpdateProfileRequestSchema,
        response: { 200: MeProfileSchema },
      },
    },
    async (request) =>
      identityClient.updateMe(request.authUser!.userId, request.body, {
        requestId: request.id,
      })
  );

  app.patch(
    "/v1/me/avatar",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Profile"],
        security: [{ bearerAuth: [] }],
        body: SetAvatarRequestSchema,
        response: { 200: MeProfileSchema },
      },
    },
    async (request) => {
      const userId = request.authUser!.userId;
      const meta = { requestId: request.id };

      const media = await contentClient.getMedia(
        request.body.mediaId,
        meta,
        userId
      );
      if (media.purpose !== "avatar") {
        throw Errors.badRequest("Media asset was not uploaded as an avatar");
      }
      if (media.status !== "ready") {
        throw Errors.conflict(`Media asset is currently ${media.status}`);
      }
      const avatarUrl = media.variants.fullUrl ?? media.variants.thumbUrl;
      if (!avatarUrl) {
        throw Errors.badRequest("Processed avatar URL is unavailable");
      }

      return identityClient.updateAvatar(userId, avatarUrl, meta);
    }
  );

  app.get(
    "/v1/users/:handle",
    {
      preHandler: [optionalAuth],
      schema: {
        tags: ["Profile"],
        params: z.object({ handle: HandleSchema }),
        response: { 200: ProfileViewSchema },
      },
    },
    async (request) =>
      identityClient.getProfileViewByHandle(
        request.params.handle,
        { requestId: request.id },
        request.authUser?.userId
      )
  );
}