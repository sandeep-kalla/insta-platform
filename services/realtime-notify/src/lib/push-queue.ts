import { Queue } from "bullmq";
import type { PushNotificationJobData } from "@insta/contracts";
import { redis } from "./redis.js";

export const PUSH_QUEUE_NAME = "push-notifications";

export const pushQueue = new Queue<PushNotificationJobData>(PUSH_QUEUE_NAME, {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: { age: 3_600, count: 1_000 },
    removeOnFail: { age: 86_400, count: 1_000 },
  },
});

export async function enqueuePush(
  job: PushNotificationJobData
): Promise<void> {
  try {
    await pushQueue.add("send-push", job);
  } catch (err) {
    console.error("[pushQueue] Failed to enqueue push:", err);
  }
}