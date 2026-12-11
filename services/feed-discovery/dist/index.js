import { Errors } from "@insta/shared-errors";
import { createFastifyApp, registerGracefulShutdown, } from "@insta/shared-fastify";
import { env } from "./env.js";
import { checkRedisHealth, redis } from "./lib/redis.js";
import { safeCompareKey } from "./lib/security.js";
import { feedRoutes } from "./routes/feed.routes.js";
import { startFeedEventConsumer } from "./workers/event-consumer.js";
const app = await createFastifyApp({
    serviceName: "feed-discovery",
    enableSwagger: false,
    readinessCheck: checkRedisHealth,
});
app.addHook("onRequest", async (request) => {
    if (!request.url.startsWith("/internal/"))
        return;
    const key = request.headers["x-internal-key"];
    if (typeof key !== "string" || !safeCompareKey(key, env.INTERNAL_API_KEY)) {
        throw Errors.unauthorized("Invalid internal service credentials");
    }
});
await app.register(feedRoutes);
const consumer = startFeedEventConsumer(app.log);
registerGracefulShutdown(app, async () => {
    await consumer.stop();
    await redis.quit();
});
await app.listen({ port: env.FEED_SERVICE_PORT, host: "0.0.0.0" });
//# sourceMappingURL=index.js.map