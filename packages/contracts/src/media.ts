import { z } from "zod";

export const MediaPurposeSchema = z.enum(["avatar", "post", "story", "reel"]);
export const MediaKindSchema = z.enum(["image", "video"]);
export const MediaStatusSchema = z.enum([
  "pending",
  "processing",
  "ready",
  "failed",
]);

export const InitMediaUploadRequestSchema = z.object({
  purpose: MediaPurposeSchema,
  mimeType: z.enum([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/heic",
    "video/mp4",
    "video/quicktime",
  ]),
  sizeBytes: z.number().int().positive().max(100 * 1024 * 1024), // 100 MB ceiling
});

export const InitMediaUploadResponseSchema = z.object({
  mediaId: z.string().uuid(),
  uploadUrl: z.string().url(),
  uploadMethod: z.literal("PUT"),
  requiredHeaders: z.record(z.string(), z.string()),
  expiresInSeconds: z.number().int(),
});

export const MediaVariantsSchema = z.object({
  fullUrl: z.string().url().optional(),
  thumbUrl: z.string().url().optional(),
  hlsPlaylistUrl: z.string().url().optional(),
});

export const MediaAssetSchema = z.object({
  id: z.string().uuid(),
  ownerId: z.string().uuid(),
  purpose: MediaPurposeSchema,
  kind: MediaKindSchema,
  status: MediaStatusSchema,
  mimeType: z.string(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  durationMs: z.number().int().nullable(),
  blurhash: z.string().nullable(),
  variants: MediaVariantsSchema,
  errorMessage: z.string().nullable(),
  createdAt: z.string(),
});

export const MediaProcessingResultSchema = z.object({
  status: z.enum(["ready", "failed"]),
  width: z.number().int().nullable().optional(),
  height: z.number().int().nullable().optional(),
  durationMs: z.number().int().nullable().optional(),
  blurhash: z.string().nullable().optional(),
  variants: MediaVariantsSchema.optional(),
  errorMessage: z.string().nullable().optional(),
});

export interface MediaProcessJobData {
  mediaId: string;
  ownerId: string;
  kind: z.infer<typeof MediaKindSchema>;
  purpose: z.infer<typeof MediaPurposeSchema>;
  rawKey: string;
  mimeType: string;
}

export type InitMediaUploadRequest = z.infer<typeof InitMediaUploadRequestSchema>;
export type InitMediaUploadResponse = z.infer<typeof InitMediaUploadResponseSchema>;
export type MediaVariants = z.infer<typeof MediaVariantsSchema>;
export type MediaAsset = z.infer<typeof MediaAssetSchema>;
export type MediaProcessingResult = z.infer<typeof MediaProcessingResultSchema>;