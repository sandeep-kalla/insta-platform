import { Errors } from "@insta/shared-errors";

export interface TimeIdCursor {
  createdAt: Date;
  id: string;
}

export function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(
    JSON.stringify({ t: createdAt.toISOString(), i: id })
  ).toString("base64url");
}

export function decodeCursor(raw: string): TimeIdCursor {
  try {
    const parsed = JSON.parse(
      Buffer.from(raw, "base64url").toString("utf8")
    ) as { t?: unknown; i?: unknown };

    if (typeof parsed.t !== "string" || typeof parsed.i !== "string") {
      throw new Error("Invalid shape");
    }
    const createdAt = new Date(parsed.t);
    if (Number.isNaN(createdAt.getTime())) {
      throw new Error("Invalid timestamp");
    }
    return { createdAt, id: parsed.i };
  } catch {
    throw Errors.badRequest("Invalid pagination cursor");
  }
}