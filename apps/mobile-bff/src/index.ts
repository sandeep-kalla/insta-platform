import rateLimit from "@fastify/rate-limit";
import {
  createFastifyApp,
  registerGracefulShutdown,
} from "@insta/shared-fastify";
import { env } from "./env.js";
import { checkRedisHealth, redis } from "./lib/redis.js";
import { authRoutes } from "./routes/auth.routes.js";
import { userRoutes } from "./routes/user.routes.js";
import { mediaRoutes } from "./routes/media.routes.js";
import { socialRoutes } from "./routes/social.routes.js";
import { postRoutes } from "./routes/post.routes.js";
import { storyRoutes } from "./routes/story.routes.js";
import { feedRoutes } from "./routes/feed.routes.js";
import { chatRoutes } from "./routes/chat.routes.js";
import { notificationRoutes } from "./routes/notification.routes.js";
import { mediaProxyRoutes } from "./routes/media-proxy.routes.js";

const corsOrigin =
  env.CORS_ORIGINS === "*"
    ? true
    : env.CORS_ORIGINS.split(",")
        .map((o) => o.trim())
        .filter(Boolean);

const app = await createFastifyApp({
  serviceName: "mobile-bff",
  enableSwagger: env.NODE_ENV !== "production",
  corsOrigin,
  readinessCheck: checkRedisHealth,
});

await app.register(rateLimit, {
  global: true,
  max: 120,
  timeWindow: "1 minute",
  redis,
  keyGenerator: (req) => req.authUser?.userId ?? req.ip,
});

// Expose live OpenAPI 3.1 contract for Flutter client generation
app.get("/openapi.json", { schema: { hide: true } }, async () => app.swagger());

await app.register(authRoutes);
await app.register(userRoutes);
await app.register(socialRoutes);
await app.register(mediaRoutes);
await app.register(mediaProxyRoutes);
await app.register(postRoutes);
await app.register(storyRoutes);
await app.register(feedRoutes);
await app.register(chatRoutes);
await app.register(notificationRoutes);

registerGracefulShutdown(app, async () => {
  await redis.quit();
});

await app.listen({ port: env.BFF_PORT, host: process.env.HOST ?? "0.0.0.0" });