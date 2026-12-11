import { queueRedis } from "./queue.js";

export const DOMAIN_EVENTS_STREAM = "insta:events";

export type ContentEventType =
  | "post.created"
  | "post.deleted"
  | "post.liked"
  | "comment.created"
  | "story.created";

export async function publishContentEvent(
  type: ContentEventType,
  payload: Record<string, unknown>
): Promise<void> {
  try {
    await queueRedis.xadd(
      DOMAIN_EVENTS_STREAM,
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