import { Redis } from "ioredis";
import { env } from "../env.js";
export const redis = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
});
// Dedicated connections for Socket.IO Redis adapter & blocking consumers
export const pubRedis = new Redis(env.REDIS_URL);
export const subRedis = pubRedis.duplicate();
export const streamRedis = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
});
export const workerRedis = new Redis(env.REDIS_URL, {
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