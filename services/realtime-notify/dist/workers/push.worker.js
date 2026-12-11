import { Worker } from "bullmq";
import { getFcmMessaging } from "../lib/fcm.js";
import { PUSH_QUEUE_NAME } from "../lib/push-queue.js";
import { workerRedis } from "../lib/redis.js";
import { getUserDeviceTokens, removeDeviceTokensByValues, } from "../services/notification.service.js";
const PERMANENT_TOKEN_ERRORS = new Set([
    "messaging/registration-token-not-registered",
    "messaging/invalid-registration-token",
    "messaging/mismatched-credential",
    // Payloads here are server-built string maps, so a per-token
    // invalid-argument means the token itself is malformed/dead (e.g. legacy
    // mock tokens) - prune it instead of retrying forever.
    "messaging/invalid-argument",
]);
const FCM_MULTICAST_LIMIT = 500;
export function startPushWorker(logger) {
    const messaging = getFcmMessaging();
    if (!messaging) {
        logger.warn("Firebase credentials not set; push worker running in log-only dev mode");
    }
    const worker = new Worker(PUSH_QUEUE_NAME, async (job) => {
        const devices = await getUserDeviceTokens(job.data.recipientId);
        if (devices.length === 0)
            return;
        const tokens = devices.map((d) => d.token);
        if (!messaging) {
            logger.info({
                recipientId: job.data.recipientId,
                deviceCount: tokens.length,
                title: job.data.title,
                body: job.data.body,
                data: job.data.data,
            }, "Push notification simulated (no Firebase credentials)");
            return;
        }
        const staleTokens = [];
        let totalSuccess = 0;
        let transientFailures = 0;
        for (let i = 0; i < tokens.length; i += FCM_MULTICAST_LIMIT) {
            const batch = tokens.slice(i, i + FCM_MULTICAST_LIMIT);
            const batchRes = await messaging.sendEachForMulticast({
                tokens: batch,
                notification: {
                    title: job.data.title,
                    body: job.data.body,
                },
                data: job.data.data,
                android: {
                    priority: "high",
                    notification: {
                        channelId: "instaura_high_importance",
                        sound: "default",
                    },
                },
                apns: {
                    payload: {
                        aps: {
                            sound: "default",
                            badge: 1,
                        },
                    },
                },
            });
            totalSuccess += batchRes.successCount;
            batchRes.responses.forEach((resp, idx) => {
                if (resp.success)
                    return;
                const code = resp.error?.code ?? "unknown";
                const failedToken = batch[idx];
                if (failedToken && PERMANENT_TOKEN_ERRORS.has(code)) {
                    staleTokens.push(failedToken);
                }
                else {
                    transientFailures += 1;
                    logger.warn({ code, message: resp.error?.message, recipientId: job.data.recipientId }, "Transient FCM delivery error");
                }
            });
        }
        if (staleTokens.length > 0) {
            await removeDeviceTokensByValues(staleTokens);
            logger.info({ prunedCount: staleTokens.length, recipientId: job.data.recipientId }, "Pruned unregistered FCM device tokens");
        }
        logger.info({
            recipientId: job.data.recipientId,
            sent: totalSuccess,
            pruned: staleTokens.length,
            transientFailures,
        }, "FCM multicast completed");
        // Re-throw only if all valid deliveries failed transiently so BullMQ retries
        if (totalSuccess === 0 && transientFailures > 0) {
            throw new Error(`FCM delivery failed transiently (${transientFailures} devices)`);
        }
    }, {
        connection: workerRedis,
        concurrency: 5,
    });
    worker.on("error", (err) => {
        logger.error({ err }, "Push worker Redis error");
    });
    return worker;
}
//# sourceMappingURL=push.worker.js.map