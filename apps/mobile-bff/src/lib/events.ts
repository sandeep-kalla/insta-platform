import { redis } from "./redis.js";

const STREAM_KEY = "insta:events";

export type SocialEventType =
  | "user.followed"
  | "follow.requested"
  | "follow.accepted";

export async function publishSocialEvent(
  type: SocialEventType,
  payload: Record<string, unknown>
): Promise<void> {
  try {
    await redis.xadd(
      STREAM_KEY,
      "MAXLEN",
      "~",
      "100000",
      "*",
      "type",
      type,
      "payload",
      JSON.stringify(payload),
      "occurredAt",
      new Date().toISOString()
    );
  } catch (err) {
    console.error(`[events] Failed to publish ${type}:`, err);
  }
}