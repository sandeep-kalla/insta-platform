import { readFileSync } from "node:fs";
import {
  cert,
  getApps,
  initializeApp,
  type ServiceAccount,
} from "firebase-admin/app";
import { getMessaging, type Messaging } from "firebase-admin/messaging";
import { env } from "../env.js";

let cachedMessaging: Messaging | null | undefined;

function loadServiceAccount(): ServiceAccount | null {
  if (env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim()) {
    const raw = readFileSync(env.FIREBASE_SERVICE_ACCOUNT_PATH.trim(), "utf8");
    return JSON.parse(raw) as ServiceAccount;
  }

  if (
    env.FIREBASE_PROJECT_ID &&
    env.FIREBASE_CLIENT_EMAIL &&
    env.FIREBASE_PRIVATE_KEY
  ) {
    return {
      projectId: env.FIREBASE_PROJECT_ID,
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
      // Restore literal newlines from .env / Docker env strings
      privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    };
  }

  return null;
}

export function getFcmMessaging(): Messaging | null {
  if (cachedMessaging !== undefined) return cachedMessaging;

  const serviceAccount = loadServiceAccount();
  if (!serviceAccount) {
    cachedMessaging = null;
    return null;
  }

  const app =
    getApps()[0] ??
    initializeApp({
      credential: cert(serviceAccount),
    });

  cachedMessaging = getMessaging(app);
  return cachedMessaging;
}
