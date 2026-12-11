import { streamRedis } from "../lib/redis.js";
import { fanoutPostCreated, fanoutPostDeleted, } from "../services/feed.service.js";
const STREAM_KEY = "insta:events";
const GROUP_NAME = "feed-fanout";
const CONSUMER_NAME = `feed-worker-${process.pid}`;
function parseFields(flat) {
    const map = {};
    for (let i = 0; i < flat.length; i += 2) {
        const key = flat[i];
        const val = flat[i + 1];
        if (key !== undefined && val !== undefined) {
            map[key] = val;
        }
    }
    return map;
}
export function startFeedEventConsumer(logger) {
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
            const payload = JSON.parse(payloadRaw);
            if (type === "post.created" &&
                typeof payload.postId === "string" &&
                typeof payload.authorId === "string" &&
                typeof payload.createdAt === "string") {
                await fanoutPostCreated({
                    postId: payload.postId,
                    authorId: payload.authorId,
                    createdAt: payload.createdAt,
                });
                logger.debug({ eventId: id, postId: payload.postId }, "Fanned out post.created");
            }
            else if (type === "post.deleted" &&
                typeof payload.postId === "string" &&
                typeof payload.authorId === "string") {
                await fanoutPostDeleted({
                    postId: payload.postId,
                    authorId: payload.authorId,
                });
                logger.debug({ eventId: id, postId: payload.postId }, "Cleaned up post.deleted");
            }
            await streamRedis.xack(STREAM_KEY, GROUP_NAME, id);
        }
        catch (err) {
            logger.error({ err, eventId: id, type }, "Failed to process feed event");
        }
    }
    async function loop() {
        await ensureGroup();
        logger.info({ stream: STREAM_KEY, group: GROUP_NAME, consumer: CONSUMER_NAME }, "Feed event consumer started");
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
                logger.error({ err }, "Error reading from insta:events stream");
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