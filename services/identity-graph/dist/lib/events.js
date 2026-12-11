import { Redis } from "ioredis";
import { env } from "../env.js";
export const DOMAIN_EVENTS_STREAM = "insta:events";
export const eventsRedis = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 2,
});
export async function publishIdentityEvent(type, payload) {
    try {
        await eventsRedis.xadd(DOMAIN_EVENTS_STREAM, "MAXLEN", "~", "100000", "*", "type", type, "payload", JSON.stringify(payload), "occurredAt", new Date().toISOString());
    }
    catch (err) {
        console.error(`[events] Failed to publish ${type}:`, err);
    }
}
//# sourceMappingURL=events.js.map