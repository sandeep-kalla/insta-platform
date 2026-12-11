import { z } from "zod";
import { CursorPaginationQuerySchema, PaginatedRawNotificationsResponseSchema, RegisterDeviceTokenRequestSchema, UnreadCountsSchema, UnregisterDeviceTokenRequestSchema, } from "@insta/contracts";
import { getUnreadCounts, listNotifications, markAllNotificationsRead, registerDeviceToken, unregisterDeviceToken, } from "../services/notification.service.js";
export async function notificationRoutes(app) {
    app.get("/internal/notifications/:userId", {
        schema: {
            params: z.object({ userId: z.string().uuid() }),
            querystring: CursorPaginationQuerySchema,
            response: { 200: PaginatedRawNotificationsResponseSchema },
        },
    }, async (request) => listNotifications({
        recipientId: request.params.userId,
        limit: request.query.limit,
        cursor: request.query.cursor,
    }));
    app.post("/internal/notifications/:userId/read-all", {
        schema: {
            params: z.object({ userId: z.string().uuid() }),
            response: { 204: z.null() },
        },
    }, async (request, reply) => {
        await markAllNotificationsRead(request.params.userId);
        return reply.status(204).send(null);
    });
    app.get("/internal/unread-counts/:userId", {
        schema: {
            params: z.object({ userId: z.string().uuid() }),
            response: { 200: UnreadCountsSchema },
        },
    }, async (request) => getUnreadCounts(request.params.userId));
    app.post("/internal/devices/:userId/push-token", {
        schema: {
            params: z.object({ userId: z.string().uuid() }),
            body: RegisterDeviceTokenRequestSchema,
            response: { 204: z.null() },
        },
    }, async (request, reply) => {
        await registerDeviceToken(request.params.userId, request.body);
        return reply.status(204).send(null);
    });
    app.delete("/internal/devices/:userId/push-token", {
        schema: {
            params: z.object({ userId: z.string().uuid() }),
            body: UnregisterDeviceTokenRequestSchema,
            response: { 204: z.null() },
        },
    }, async (request, reply) => {
        await unregisterDeviceToken(request.params.userId, request.body.token);
        return reply.status(204).send(null);
    });
}
//# sourceMappingURL=notification.routes.js.map