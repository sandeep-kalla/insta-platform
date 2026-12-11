import { Queue } from "bullmq";
import { redis } from "./redis.js";
export const PUSH_QUEUE_NAME = "push-notifications";
export const pushQueue = new Queue(PUSH_QUEUE_NAME, {
    connection: redis,
    defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2_000 },
        removeOnComplete: { age: 3_600, count: 1_000 },
        removeOnFail: { age: 86_400, count: 1_000 },
    },
});
export async function enqueuePush(job) {
    try {
        await pushQueue.add("send-push", job);
    }
    catch (err) {
        console.error("[pushQueue] Failed to enqueue push:", err);
    }
}
//# sourceMappingURL=push-queue.js.map