import { z } from "zod";
import {
  AuthResponseSchema,
  LoginRequestSchema,
  LogoutRequestSchema,
  RefreshRequestSchema,
  RegisterRequestSchema,
} from "@insta/contracts";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import { identityClient } from "../lib/identity-client.js";
import { requireAuth } from "../plugins/auth.js";

const authRateLimit = {
  rateLimit: {
    max: 15,
    timeWindow: "1 minute",
  },
};

export async function authRoutes(app: TypedFastifyInstance) {
  app.post(
    "/v1/auth/register",
    {
      config: authRateLimit,
      schema: {
        tags: ["Auth"],
        body: RegisterRequestSchema,
        response: { 201: AuthResponseSchema },
      },
    },
    async (request, reply) => {
      const result = await identityClient.register(request.body, {
        requestId: request.id,
        clientIp: request.ip,
      });
      return reply.status(201).send(result);
    }
  );

  app.post(
    "/v1/auth/login",
    {
      config: authRateLimit,
      schema: {
        tags: ["Auth"],
        body: LoginRequestSchema,
        response: { 200: AuthResponseSchema },
      },
    },
    async (request) =>
      identityClient.login(request.body, {
        requestId: request.id,
        clientIp: request.ip,
      })
  );

  app.post(
    "/v1/auth/refresh",
    {
      config: authRateLimit,
      schema: {
        tags: ["Auth"],
        body: RefreshRequestSchema,
        response: { 200: AuthResponseSchema },
      },
    },
    async (request) =>
      identityClient.refresh(request.body, {
        requestId: request.id,
        clientIp: request.ip,
      })
  );

  app.post(
    "/v1/auth/logout",
    {
      preHandler: [requireAuth],
      schema: {
        tags: ["Auth"],
        security: [{ bearerAuth: [] }],
        body: LogoutRequestSchema,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await identityClient.logout(
        {
          userId: request.authUser!.userId,
          refreshToken: request.body.refreshToken,
        },
        { requestId: request.id, clientIp: request.ip }
      );
      return reply.status(204).send(null);
    }
  );
}