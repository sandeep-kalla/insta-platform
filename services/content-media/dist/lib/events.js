import { queueRedis } from "./queue.js";
export const DOMAIN_EVENTS_STREAM = "insta:events";
export async function publishContentEvent(type, payload) {
    try {
        await queueRedis.xadd(DOMAIN_EVENTS_STREAM, "MAXLEN", "~", "100000", "*", "type", type, "payload", JSON.stringify(payload), "occurredAt", new Date().toISOString());
    }
    catch (err) {
        console.error(`[events] Failed to publish ${type}:`, err);
    }
}
//# sourceMappingURL=events.js.map