import type { Readable } from "node:stream";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { z } from "zod";
import { Errors } from "@insta/shared-errors";
import type { TypedFastifyInstance } from "@insta/shared-fastify";
import { env } from "../env.js";

const s3 = new S3Client({
  region: env.S3_REGION,
  endpoint: env.S3_ENDPOINT,
  forcePathStyle: true,
  // Match media-worker's B2-compatible checksum settings
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
  credentials: {
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
  },
});

function inferContentType(key: string): string {
  const lower = key.toLowerCase();
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".m3u8")) return "application/vnd.apple.mpegurl";
  if (lower.endsWith(".ts")) return "video/mp2t";
  if (lower.endsWith(".mp4")) return "video/mp4";
  return "application/octet-stream";
}

export async function mediaProxyRoutes(app: TypedFastifyInstance) {
  app.get(
    "/public/*",
    {
      schema: {
        tags: ["Media"],
        params: z.object({ "*": z.string().min(1) }),
      },
    },
    async (request, reply) => {
      const wildcard = request.params["*"];
      if (
        !wildcard ||
        wildcard.includes("\0") ||
        wildcard.split("/").includes("..")
      ) {
        throw Errors.badRequest("Invalid media path");
      }

      const key = `public/${wildcard}`;
      const range =
        typeof request.headers.range === "string"
          ? request.headers.range
          : undefined;

      try {
        const obj = await s3.send(
          new GetObjectCommand({
            Bucket: env.S3_BUCKET,
            Key: key,
            ...(range ? { Range: range } : {}),
          })
        );

        if (!obj.Body) {
          throw Errors.notFound("Media file");
        }

        reply.header(
          "Content-Type",
          obj.ContentType ?? inferContentType(key)
        );
        reply.header(
          "Cache-Control",
          "public, max-age=31536000, immutable"
        );
        reply.header("Accept-Ranges", "bytes");

        if (obj.ContentLength !== undefined) {
          reply.header("Content-Length", obj.ContentLength);
        }
        if (obj.ETag) {
          reply.header("ETag", obj.ETag);
        }
        if (obj.ContentRange) {
          reply.header("Content-Range", obj.ContentRange);
          reply.status(206);
        }

        return reply.send(obj.Body as Readable);
      } catch (err) {
        const meta = (err as { name?: string; $metadata?: { httpStatusCode?: number } });
        if (
          meta?.name === "NoSuchKey" ||
          meta?.$metadata?.httpStatusCode === 404
        ) {
          throw Errors.notFound("Media file");
        }
        throw err;
      }
    }
  );
}
