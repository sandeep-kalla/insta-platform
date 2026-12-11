import { z } from "zod";
const EnvSchema = z.object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    CONTENT_SERVICE_PORT: z.coerce.number().int().default(3002),
    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1),
    INTERNAL_API_KEY: z.string().min(16),
    S3_ENDPOINT: z.string().url(),
    S3_REGION: z.string().default("us-east-1"),
    S3_ACCESS_KEY: z.string().min(1),
    S3_SECRET_KEY: z.string().min(1),
    S3_BUCKET: z.string().min(1),
    S3_PUBLIC_BASE_URL: z.string().url(),
});
export const env = EnvSchema.parse(process.env);
//# sourceMappingURL=env.js.map