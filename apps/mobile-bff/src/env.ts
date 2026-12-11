import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  BFF_PORT: z.coerce.number().int().default(3000),
  REDIS_URL: z.string().min(1),
  IDENTITY_SERVICE_URL: z.string().url(),
  INTERNAL_API_KEY: z.string().min(16),
  JWT_ACCESS_SECRET: z.string().min(32),
  CONTENT_SERVICE_URL: z.string().url(),
  FEED_SERVICE_URL: z.string().url(),
  REALTIME_SERVICE_URL: z.string().url(),
  S3_ENDPOINT: z.string().url(),
  S3_REGION: z.string().min(1).default("us-east-1"),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  CORS_ORIGINS: z.string().default("*"),
});

export const env = EnvSchema.parse(process.env);