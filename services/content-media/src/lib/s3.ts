import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../env.js";

export const s3 = new S3Client({
  region: env.S3_REGION,
  endpoint: env.S3_ENDPOINT,
  forcePathStyle: true,
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
  credentials: {
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
  },
});

export async function createPresignedPutUrl(params: {
  key: string;
  mimeType: string;
  expiresInSeconds?: number;
}): Promise<string> {
  const command = new PutObjectCommand({
    Bucket: env.S3_BUCKET,
    Key: params.key,
    ContentType: params.mimeType,
  });

  return getSignedUrl(s3, command, {
    expiresIn: params.expiresInSeconds ?? 600,
  });
}

export async function headRawObject(key: string): Promise<{
  contentLength: number;
  contentType?: string;
} | null> {
  try {
    const res = await s3.send(
      new HeadObjectCommand({ Bucket: env.S3_BUCKET, Key: key })
    );
    return {
      contentLength: res.ContentLength ?? 0,
      contentType: res.ContentType,
    };
  } catch {
    return null;
  }
}