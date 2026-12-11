import type { Server as HttpServer } from "node:http";
import { createAdapter } from "@socket.io/redis-adapter";
import type { FastifyBaseLogger } from "fastify";
import { Server } from "socket.io";
import { SendMessageRequestSchema } from "@insta/contracts";
import { pubRedis, subRedis } from "../lib/redis.js";
import { verifySocketJwt } from "../lib/security.js";
import {
  isConversationParticipant,
  markConversationRead,
  sendMessage,
} from "../services/chat.service.js";
import { getUnreadCounts } from "../services/notification.service.js";
import { setSocketServer } from "./hub.js";

interface SocketUserData {
  userId: string;
  handle: string;
}

export function attachSocketServer(
  httpServer: HttpServer,
  logger: FastifyBaseLogger
): Server {
  const io = new Server(httpServer, {
    path: "/socket.io",
    cors: { origin: true, credentials: true },
    transports: ["websocket", "polling"],
  });

  io.adapter(createAdapter(pubRedis, subRedis));
  setSocketServer(io);

  // Verify JWT access token during handshake
  io.use(async (socket, next) => {
    const authToken =
      (typeof socket.handshake.auth?.token === "string"
        ? socket.handshake.auth.token
        : undefined) ??
      (typeof socket.handshake.headers.authorization === "string"
        ? socket.handshake.headers.authorization
        : undefined);

    const user = await verifySocketJwt(authToken);
    if (!user) {
      return next(new Error("UNAUTHORIZED"));
    }

    (socket.data as SocketUserData).userId = user.userId;
    (socket.data as SocketUserData).handle = user.handle;
    return next();
  });

  io.on("connection", (socket) => {
    const { userId, handle } = socket.data as SocketUserData;
    void socket.join(`user:${userId}`);
    logger.debug({ socketId: socket.id, userId, handle }, "Socket connected");

    // Push fresh unread counts immediately on connect
    void getUnreadCounts(userId)
      .then((counts) => socket.emit("unread:counts", counts))
      .catch(() => undefined);

    socket.on(
      "conversation:join",
      async (
        payload: { conversationId?: string },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const convId = payload?.conversationId;
        if (!convId) {
          ack?.({ ok: false, error: "Missing conversationId" });
          return;
        }
        const allowed = await isConversationParticipant(convId, userId);
        if (!allowed) {
          ack?.({ ok: false, error: "Forbidden" });
          return;
        }
        await socket.join(`conv:${convId}`);
        ack?.({ ok: true });
      }
    );

    socket.on("conversation:leave", (payload: { conversationId?: string }) => {
      if (payload?.conversationId) {
        void socket.leave(`conv:${payload.conversationId}`);
      }
    });

    socket.on("typing:start", (payload: { conversationId?: string }) => {
      if (!payload?.conversationId) return;
      socket.to(`conv:${payload.conversationId}`).emit("typing:update", {
        conversationId: payload.conversationId,
        userId,
        handle,
        isTyping: true,
      });
    });

    socket.on("typing:stop", (payload: { conversationId?: string }) => {
      if (!payload?.conversationId) return;
      socket.to(`conv:${payload.conversationId}`).emit("typing:update", {
        conversationId: payload.conversationId,
        userId,
        handle,
        isTyping: false,
      });
    });

    socket.on(
      "message:send",
      async (
        payload: { conversationId?: string } & Record<string, unknown>,
        ack?: (res: { ok: boolean; message?: unknown; error?: string }) => void
      ) => {
        try {
          if (!payload?.conversationId) {
            ack?.({ ok: false, error: "Missing conversationId" });
            return;
          }
          const parsed = SendMessageRequestSchema.parse(payload);
          const msg = await sendMessage(payload.conversationId, userId, parsed);
          ack?.({ ok: true, message: msg });
        } catch (err) {
          ack?.({
            ok: false,
            error: err instanceof Error ? err.message : "Failed to send message",
          });
        }
      }
    );

    socket.on(
      "message:read",
      async (
        payload: { conversationId?: string; lastReadMessageId?: string },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        try {
          if (!payload?.conversationId) {
            ack?.({ ok: false, error: "Missing conversationId" });
            return;
          }
          await markConversationRead(
            payload.conversationId,
            userId,
            payload.lastReadMessageId
          );
          ack?.({ ok: true });
        } catch (err) {
          ack?.({
            ok: false,
            error: err instanceof Error ? err.message : "Failed to mark read",
          });
        }
      }
    );

    socket.on("disconnect", (reason) => {
      logger.debug({ socketId: socket.id, userId, reason }, "Socket disconnected");
    });
  });

  return io;
}