import { Redis } from "ioredis";
import { env } from "../env.js";
export const redis = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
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