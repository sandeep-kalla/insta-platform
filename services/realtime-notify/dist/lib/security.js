import { timingSafeEqual } from "node:crypto";
import { jwtVerify } from "jose";
import { env } from "../env.js";
const accessSecretKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
export function safeCompareKey(incoming, expected) {
    const a = Buffer.from(incoming);
    const b = Buffer.from(expected);
    if (a.length !== b.length)
        return false;
    return timingSafeEqual(a, b);
}
export async function verifySocketJwt(rawToken) {
    if (!rawToken)
        return null;
    const token = rawToken.startsWith("Bearer ")
        ? rawToken.slice(7).trim()
        : rawToken.trim();
    if (!token)
        return null;
    try {
        const { payload } = await jwtVerify(token, accessSecretKey, {
            algorithms: ["HS256"],
        });
        if (typeof payload.sub !== "string" ||
            typeof payload.handle !== "string") {
            return null;
        }
        return { userId: payload.sub, handle: payload.handle };
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=security.js.map