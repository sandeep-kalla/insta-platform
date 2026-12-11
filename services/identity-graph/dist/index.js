import { Errors } from "@insta/shared-errors";
import { createFastifyApp, registerGracefulShutdown, } from "@insta/shared-fastify";
import { checkDbHealth, pool } from "./db/index.js";
import { env } from "./env.js";
import { safeCompareKey } from "./lib/security.js";
import { authRoutes } from "./routes/auth.routes.js";
import { userRoutes } from "./routes/user.routes.js";
import { socialRoutes } from "./routes/social.routes.js";
import { eventsRedis } from "./lib/events.js";
const app = await createFastifyApp({
    serviceName: "identity-graph",
    enableSwagger: false, // Internal service; BFF owns public OpenAPI
    readinessCheck: checkDbHealth,
});
// Protect all /internal/* endpoints with shared service key
app.addHook("onRequest", async (request) => {
    if (!request.url.startsWith("/internal/"))
        return;
    const key = request.headers["x-internal-key"];
    if (typeof key !== "string" || !safeCompareKey(key, env.INTERNAL_API_KEY)) {
        throw Errors.unauthorized("Invalid internal service credentials");
    }
});
await app.register(authRoutes);
await app.register(userRoutes);
await app.register(socialRoutes);
registerGracefulShutdown(app, async () => {
    await eventsRedis.quit();
    await pool.end();
});
await app.listen({ port: env.IDENTITY_SERVICE_PORT, host: "0.0.0.0" });
//# sourceMappingURL=index.js.map