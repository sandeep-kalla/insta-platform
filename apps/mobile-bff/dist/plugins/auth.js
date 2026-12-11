import { jwtVerify } from "jose";
import { Errors } from "@insta/shared-errors";
import { env } from "../env.js";
const accessSecretKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
async function parseBearerToken(authHeader) {
    if (!authHeader?.startsWith("Bearer "))
        return null;
    const token = authHeader.slice(7).trim();
    if (!token)
        return null;
    try {
        const { payload } = await jwtVerify(token, accessSecretKey, {
            algorithms: ["HS256"],
        });
        if (typeof payload.sub !== "string" ||
            typeof payload.handle !== "string" ||
            typeof payload.jti !== "string") {
            return null;
        }
        return {
            userId: payload.sub,
            handle: payload.handle,
            jti: payload.jti,
        };
    }
    catch {
        return null;
    }
}
export async function requireAuth(request) {
    const user = await parseBearerToken(request.headers.authorization);
    if (!user) {
        throw Errors.unauthorized("Invalid or expired access token");
    }
    request.authUser = user;
}
export async function optionalAuth(request) {
    const user = await parseBearerToken(request.headers.authorization);
    if (user) {
        request.authUser = user;
    }
}
//# sourceMappingURL=auth.js.map