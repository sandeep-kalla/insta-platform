import { z } from "zod";
const EnvSchema = z.object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    FEED_SERVICE_PORT: z.coerce.number().int().default(3003),
    REDIS_URL: z.string().min(1),
    IDENTITY_SERVICE_URL: z.string().url(),
    CONTENT_SERVICE_URL: z.string().url(),
    INTERNAL_API_KEY: z.string().min(16),
});
export const env = EnvSchema.parse(process.env);
//# sourceMappingURL=env.js.map