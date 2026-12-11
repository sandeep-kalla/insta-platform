import { Errors } from "@insta/shared-errors";
import { createFastifyApp, registerGracefulShutdown, } from "@insta/shared-fastify";
import { checkDbHealth, pool } from "./db/index.js";
import { env } from "./env.js";
import { mediaQueue, queueRedis } from "./lib/queue.js";
import { safeCompareKey } from "./lib/security.js";
import { mediaRoutes } from "./routes/media.routes.js";
import { storyRoutes } from "./routes/story.routes.js";
import { commentRoutes } from "./routes/comment.routes.js";
import { postRoutes } from "./routes/post.routes.js";
const app = await createFastifyApp({
    serviceName: "content-media",
    enableSwagger: false,
    readinessCheck: checkDbHealth,
});
app.addHook("onRequest", async (request) => {
    if (!request.url.startsWith("/internal/"))
        return;
    const key = request.headers["x-internal-key"];
    if (typeof key !== "string" || !safeCompareKey(key, env.INTERNAL_API_KEY)) {
        throw Errors.unauthorized("Invalid internal service credentials");
    }
});
await app.register(mediaRoutes);
await app.register(postRoutes);
await app.register(commentRoutes);
await app.register(storyRoutes);
registerGracefulShutdown(app, async () => {
    await mediaQueue.close();
    await queueRedis.quit();
    await pool.end();
});
await app.listen({ port: env.CONTENT_SERVICE_PORT, host: "0.0.0.0" });
//# sourceMappingURL=index.js.map