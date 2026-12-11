import { z } from "zod";
import {
  AuthResponseSchema,
  LoginRequestSchema,
  LogoutRequestSchema,
  RefreshRequestSchema,
  RegisterRequestSchema,
} from "@insta/contracts";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import {
  loginUser,
  logoutSession,
  registerUser,
  rotateRefreshToken,
} from "../services/auth.service.js";

export async function authRoutes(app: TypedFastifyInstance) {
  app.post(
    "/internal/auth/register",
    {
      schema: {
        body: RegisterRequestSchema,
        response: { 201: AuthResponseSchema },
      },
    },
    async (request, reply) => {
      const clientIp =
        (request.headers["x-forwarded-for"] as string | undefined) ??
        request.ip;
      const result = await registerUser(request.body, clientIp);
      return reply.status(201).send(result);
    }
  );

  app.post(
    "/internal/auth/login",
    {
      schema: {
        body: LoginRequestSchema,
        response: { 200: AuthResponseSchema },
      },
    },
    async (request) => {
      const clientIp =
        (request.headers["x-forwarded-for"] as string | undefined) ??
        request.ip;
      return loginUser(request.body, clientIp);
    }
  );

  app.post(
    "/internal/auth/refresh",
    {
      schema: {
        body: RefreshRequestSchema,
        response: { 200: AuthResponseSchema },
      },
    },
    async (request) => {
      const clientIp =
        (request.headers["x-forwarded-for"] as string | undefined) ??
        request.ip;
      return rotateRefreshToken(request.body, clientIp);
    }
  );

  app.post(
    "/internal/auth/logout",
    {
      schema: {
        body: LogoutRequestSchema.extend({ userId: z.string().uuid() }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await logoutSession(request.body.userId, request.body.refreshToken);
      return reply.status(204).send(null);
    }
  );
}