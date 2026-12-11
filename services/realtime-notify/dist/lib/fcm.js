import { readFileSync } from "node:fs";
import { cert, getApps, initializeApp, } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import { env } from "../env.js";
let cachedMessaging;
function loadServiceAccount() {
    if (env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim()) {
        const raw = readFileSync(env.FIREBASE_SERVICE_ACCOUNT_PATH.trim(), "utf8");
        return JSON.parse(raw);
    }
    if (env.FIREBASE_PROJECT_ID &&
        env.FIREBASE_CLIENT_EMAIL &&
        env.FIREBASE_PRIVATE_KEY) {
        return {
            projectId: env.FIREBASE_PROJECT_ID,
            clientEmail: env.FIREBASE_CLIENT_EMAIL,
            // Restore literal newlines from .env / Docker env strings
            privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
        };
    }
    return null;
}
export function getFcmMessaging() {
    if (cachedMessaging !== undefined)
        return cachedMessaging;
    const serviceAccount = loadServiceAccount();
    if (!serviceAccount) {
        cachedMessaging = null;
        return null;
    }
    const app = getApps()[0] ??
        initializeApp({
            credential: cert(serviceAccount),
        });
    cachedMessaging = getMessaging(app);
    return cachedMessaging;
}
//# sourceMappingURL=fcm.js.map