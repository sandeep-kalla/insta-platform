import { Errors } from "@insta/shared-errors";
import { createFastifyApp, registerGracefulShutdown, } from "@insta/shared-fastify";
import { checkDbHealth, pool } from "./db/index.js";
import { env } from "./env.js";
import { pushQueue } from "./lib/push-queue.js";
import { checkRedisHealth, pubRedis, redis, subRedis, workerRedis, } from "./lib/redis.js";
import { safeCompareKey } from "./lib/security.js";
import { attachSocketServer } from "./realtime/socket.js";
import { chatRoutes } from "./routes/chat.routes.js";
import { notificationRoutes } from "./routes/notification.routes.js";
import { startNotificationEventConsumer } from "./workers/event-consumer.js";
import { startPushWorker } from "./workers/push.worker.js";
const app = await createFastifyApp({
    serviceName: "realtime-notify",
    enableSwagger: false,
    readinessCheck: async () => {
        const [dbOk, redisOk] = await Promise.all([
            checkDbHealth(),
            checkRedisHealth(),
        ]);
        return dbOk && redisOk;
    },
});
app.addHook("onRequest", async (request) => {
    if (!request.url.startsWith("/internal/"))
        return;
    const key = request.headers["x-internal-key"];
    if (typeof key !== "string" || !safeCompareKey(key, env.INTERNAL_API_KEY)) {
        throw Errors.unauthorized("Invalid internal service credentials");
    }
});
await app.register(chatRoutes);
await app.register(notificationRoutes);
const io = attachSocketServer(app.server, app.log);
const eventConsumer = startNotificationEventConsumer(app.log);
const pushWorker = startPushWorker(app.log);
registerGracefulShutdown(app, async () => {
    await eventConsumer.stop();
    await pushWorker.close();
    await pushQueue.close();
    await new Promise((resolve) => io.close(() => resolve()));
    await Promise.all([
        redis.quit(),
        pubRedis.quit(),
        subRedis.quit(),
        workerRedis.quit(),
        pool.end(),
    ]);
});
await app.listen({ port: env.REALTIME_SERVICE_PORT, host: "0.0.0.0" });
//# sourceMappingURL=index.js.map