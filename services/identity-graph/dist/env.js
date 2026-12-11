import { z } from "zod";
const EnvSchema = z.object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    IDENTITY_SERVICE_PORT: z.coerce.number().int().default(3001),
    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1),
    INTERNAL_API_KEY: z.string().min(16),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().default(900), // 15 minutes
    JWT_REFRESH_TTL_DAYS: z.coerce.number().int().default(30),
});
export const env = EnvSchema.parse(process.env);
//# sourceMappingURL=env.js.map