import { streamRedis } from "../lib/redis.js";
import { createNotification } from "../services/notification.service.js";
const STREAM_KEY = "insta:events";
const GROUP_NAME = "realtime-notify";
const CONSUMER_NAME = `notify-worker-${process.pid}`;
function parseFields(flat) {
    const map = {};
    for (let i = 0; i < flat.length; i += 2) {
        const key = flat[i];
        const val = flat[i + 1];
        if (key !== undefined && val !== undefined)
            map[key] = val;
    }
    return map;
}
export function startNotificationEventConsumer(logger) {
    let running = true;
    async function ensureGroup() {
        try {
            await streamRedis.xgroup("CREATE", STREAM_KEY, GROUP_NAME, "0", "MKSTREAM");
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : "";
            if (!msg.includes("BUSYGROUP"))
                throw err;
        }
    }
    async function processMessage(id, flatFields) {
        const fields = parseFields(flatFields);
        const type = fields.type;
        const payloadRaw = fields.payload;
        if (!type || !payloadRaw) {
            await streamRedis.xack(STREAM_KEY, GROUP_NAME, id);
            return;
        }
        try {
            const p = JSON.parse(payloadRaw);
            if (type === "post.liked" &&
                typeof p.postAuthorId === "string" &&
                typeof p.actorId === "string" &&
                typeof p.postId === "string") {
                await createNotification({
                    recipientId: p.postAuthorId,
                    actorId: p.actorId,
                    type: "like",
                    entityId: p.postId,
                });
            }
            else if (type === "comment.created" &&
                typeof p.postAuthorId === "string" &&
                typeof p.actorId === "string" &&
                typeof p.postId === "string") {
                if (typeof p.parentAuthorId === "string") {
                    await createNotification({
                        recipientId: p.parentAuthorId,
                        actorId: p.actorId,
                        type: "reply",
                        entityId: p.postId,
                    });
                }
                if (p.postAuthorId !== p.parentAuthorId) {
                    await createNotification({
                        recipientId: p.postAuthorId,
                        actorId: p.actorId,
                        type: "comment",
                        entityId: p.postId,
                    });
                }
            }
            else if (type === "user.followed" &&
                typeof p.targetId === "string" &&
                typeof p.actorId === "string") {
                await createNotification({
                    recipientId: p.targetId,
                    actorId: p.actorId,
                    type: "follow",
                });
            }
            else if (type === "follow.requested" &&
                typeof p.targetId === "string" &&
                typeof p.actorId === "string") {
                await createNotification({
                    recipientId: p.targetId,
                    actorId: p.actorId,
                    type: "follow_request",
                });
            }
            else if (type === "follow.accepted" &&
                typeof p.requesterId === "string" &&
                typeof p.actorId === "string") {
                await createNotification({
                    recipientId: p.requesterId,
                    actorId: p.actorId,
                    type: "follow_accept",
                });
            }
            await streamRedis.xack(STREAM_KEY, GROUP_NAME, id);
        }
        catch (err) {
            logger.error({ err, eventId: id, type }, "Failed to handle notify event");
        }
    }
    async function loop() {
        await ensureGroup();
        logger.info({ stream: STREAM_KEY, group: GROUP_NAME, consumer: CONSUMER_NAME }, "Notification event consumer started");
        while (running) {
            try {
                const res = (await streamRedis.xreadgroup("GROUP", GROUP_NAME, CONSUMER_NAME, "COUNT", 50, "BLOCK", 3000, "STREAMS", STREAM_KEY, ">"));
                if (!res)
                    continue;
                for (const [, messages] of res) {
                    for (const [id, fields] of messages) {
                        await processMessage(id, fields);
                    }
                }
            }
            catch (err) {
                if (!running)
                    break;
                logger.error({ err }, "Error reading insta:events stream");
                await new Promise((r) => setTimeout(r, 1500));
            }
        }
    }
    const loopPromise = loop();
    return {
        stop: async () => {
            running = false;
            streamRedis.disconnect();
            await loopPromise.catch(() => undefined);
        },
    };
}
//# sourceMappingURL=event-consumer.js.map