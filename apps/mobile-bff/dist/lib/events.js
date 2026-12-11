import { redis } from "./redis.js";
const STREAM_KEY = "insta:events";
export async function publishSocialEvent(type, payload) {
    try {
        await redis.xadd(STREAM_KEY, "MAXLEN", "~", "100000", "*", "type", type, "payload", JSON.stringify(payload), "occurredAt", new Date().toISOString());
    }
    catch (err) {
        console.error(`[events] Failed to publish ${type}:`, err);
    }
}
//# sourceMappingURL=events.js.map