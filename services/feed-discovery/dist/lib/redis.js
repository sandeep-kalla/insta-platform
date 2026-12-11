import { Redis } from "ioredis";
import { env } from "../env.js";
export const redis = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
});
// Separate connection dedicated to blocking XREADGROUP stream reads
export const streamRedis = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
});
export async function checkRedisHealth() {
    try {
        return (await redis.ping()) === "PONG";
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=redis.js.map