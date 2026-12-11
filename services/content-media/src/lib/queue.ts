import { Queue } from "bullmq";
import { Redis } from "ioredis";
import type { MediaProcessJobData } from "@insta/contracts";
import { env } from "../env.js";

export const MEDIA_QUEUE_NAME = "media-processing";

export const queueRedis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 2,
});

export const mediaQueue = new Queue<MediaProcessJobData>(MEDIA_QUEUE_NAME, {
  connection: queueRedis,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: { age: 3_600, count: 1_000 },
    removeOnFail: { age: 86_400, count: 1_000 },
  },
});

mediaQueue.on("error", (err) => {
  console.error("[mediaQueue] Redis error:", err);
});