import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type {
  InitMediaUploadRequest,
  InitMediaUploadResponse,
  MediaAsset,
  MediaProcessingResult,
} from "@insta/contracts";
import { Errors } from "@insta/shared-errors";
import { db } from "../db/index.js";
import { mediaAssets, type MediaAssetRow } from "../db/schema.js";
import { mediaQueue } from "../lib/queue.js";
import { createPresignedPutUrl, headRawObject } from "../lib/s3.js";

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // 100 MB

function toMediaAsset(row: MediaAssetRow): MediaAsset {
  return {
    id: row.id,
    ownerId: row.ownerId,
    purpose: row.purpose as MediaAsset["purpose"],
    kind: row.kind as MediaAsset["kind"],
    status: row.status as MediaAsset["status"],
    mimeType: row.mimeType,
    width: row.width,
    height: row.height,
    durationMs: row.durationMs,
    blurhash: row.blurhash,
    variants: row.variants ?? {},
    errorMessage: row.errorMessage,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function initMediaUpload(
  ownerId: string,
  input: InitMediaUploadRequest
): Promise<InitMediaUploadResponse> {
  const kind = input.mimeType.startsWith("video/") ? "video" : "image";

  if (input.purpose === "avatar" && kind !== "image") {
    throw Errors.badRequest("Avatar uploads must be images");
  }
  if (input.purpose === "reel" && kind !== "video") {
    throw Errors.badRequest("Reel uploads must be videos");
  }
  if (kind === "image" && input.sizeBytes > MAX_IMAGE_BYTES) {
    throw Errors.badRequest("Images must be 15 MB or smaller");
  }
  if (kind === "video" && input.sizeBytes > MAX_VIDEO_BYTES) {
    throw Errors.badRequest("Videos must be 100 MB or smaller");
  }

  const mediaId = randomUUID();
  const ext = MIME_TO_EXT[input.mimeType] ?? "bin";
  const rawKey = `raw/${ownerId}/${mediaId}.${ext}`;
  const expiresInSeconds = 600;

  await db.insert(mediaAssets).values({
    id: mediaId,
    ownerId,
    purpose: input.purpose,
    kind,
    status: "pending",
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    rawKey,
  });

  const uploadUrl = await createPresignedPutUrl({
    key: rawKey,
    mimeType: input.mimeType,
    expiresInSeconds,
  });

  return {
    mediaId,
    uploadUrl,
    uploadMethod: "PUT",
    requiredHeaders: {
      "Content-Type": input.mimeType,
    },
    expiresInSeconds,
  };
}

export async function completeMediaUpload(
  ownerId: string,
  mediaId: string
): Promise<MediaAsset> {
  const [asset] = await db
    .select()
    .from(mediaAssets)
    .where(and(eq(mediaAssets.id, mediaId), eq(mediaAssets.ownerId, ownerId)))
    .limit(1);

  if (!asset) throw Errors.notFound("Media asset");

  // Idempotent return if already processing or ready
  if (asset.status === "processing" || asset.status === "ready") {
    return toMediaAsset(asset);
  }

  const head = await headRawObject(asset.rawKey);
  if (!head || head.contentLength === 0) {
    throw Errors.badRequest(
      "Upload not found in object storage. Upload to uploadUrl before calling complete."
    );
  }

  const maxAllowed = asset.kind === "video" ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (head.contentLength > maxAllowed) {
    throw Errors.badRequest("Uploaded object exceeds size limit");
  }

  const [updated] = await db
    .update(mediaAssets)
    .set({
      status: "processing",
      sizeBytes: head.contentLength,
      errorMessage: null,
      updatedAt: new Date(),
    })
    .where(eq(mediaAssets.id, mediaId))
    .returning();

  // BullMQ v6 prohibits ":" inside custom jobId
  await mediaQueue.add(
    "process-media",
    {
      mediaId: asset.id,
      ownerId: asset.ownerId,
      kind: asset.kind as "image" | "video",
      purpose: asset.purpose as MediaAsset["purpose"],
      rawKey: asset.rawKey,
      mimeType: asset.mimeType,
    },
    { jobId: `media-${asset.id}` }
  );

  return toMediaAsset(updated ?? asset);
}

export async function getMediaAsset(
  mediaId: string,
  ownerId?: string
): Promise<MediaAsset> {
  const [asset] = await db
    .select()
    .from(mediaAssets)
    .where(
      ownerId
        ? and(eq(mediaAssets.id, mediaId), eq(mediaAssets.ownerId, ownerId))
        : eq(mediaAssets.id, mediaId)
    )
    .limit(1);

  if (!asset) throw Errors.notFound("Media asset");
  return toMediaAsset(asset);
}

export async function recordMediaProcessingResult(
  mediaId: string,
  result: MediaProcessingResult
): Promise<MediaAsset> {
  const [updated] = await db
    .update(mediaAssets)
    .set({
      status: result.status,
      width: result.width ?? null,
      height: result.height ?? null,
      durationMs: result.durationMs ?? null,
      blurhash: result.blurhash ?? null,
      variants: result.variants ?? {},
      errorMessage: result.errorMessage ?? null,
      updatedAt: new Date(),
    })
    .where(eq(mediaAssets.id, mediaId))
    .returning();

  if (!updated) throw Errors.notFound("Media asset");
  return toMediaAsset(updated);
}