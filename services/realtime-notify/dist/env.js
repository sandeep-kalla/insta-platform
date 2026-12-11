import { z } from "zod";
const EnvSchema = z.object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    REALTIME_SERVICE_PORT: z.coerce.number().int().default(3004),
    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1),
    INTERNAL_API_KEY: z.string().min(16),
    JWT_ACCESS_SECRET: z.string().min(32),
    FIREBASE_SERVICE_ACCOUNT_PATH: z.string().optional(),
    FIREBASE_PROJECT_ID: z.string().optional(),
    FIREBASE_CLIENT_EMAIL: z.string().optional(),
    FIREBASE_PRIVATE_KEY: z.string().optional(),
});
export const env = EnvSchema.parse(process.env);
//# sourceMappingURL=env.js.map