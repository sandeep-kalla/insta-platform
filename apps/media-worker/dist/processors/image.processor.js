import { encode } from "blurhash";
import sharp from "sharp";
import { deleteObjectQuietly, downloadObjectBuffer, uploadPublicObject, } from "../lib/s3.js";
export async function computeBlurhash(inputBuffer) {
    const { data, info } = await sharp(inputBuffer)
        .autoOrient()
        .resize(32, 32, { fit: "inside" })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    return encode(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), info.width, info.height, 4, 3);
}
export async function processImageJob(job) {
    const rawBuffer = await downloadObjectBuffer(job.rawKey);
    // autoOrient() applies EXIF orientation cleanly in Sharp 0.35+
    const oriented = sharp(rawBuffer).autoOrient();
    const fullResult = await oriented
        .clone()
        .resize({
        width: job.purpose === "avatar" ? 512 : 1440,
        height: job.purpose === "avatar" ? 512 : 1800,
        fit: job.purpose === "avatar" ? "cover" : "inside",
        withoutEnlargement: true,
    })
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true });
    const thumbResult = await oriented
        .clone()
        .resize({
        width: job.purpose === "avatar" ? 160 : 480,
        height: job.purpose === "avatar" ? 160 : 600,
        fit: job.purpose === "avatar" ? "cover" : "inside",
        withoutEnlargement: true,
    })
        .webp({ quality: 75 })
        .toBuffer();
    const blurhash = await computeBlurhash(fullResult.data);
    const prefix = `public/${job.ownerId}/${job.mediaId}`;
    const [fullUrl, thumbUrl] = await Promise.all([
        uploadPublicObject({
            key: `${prefix}/full.webp`,
            body: fullResult.data,
            contentType: "image/webp",
        }),
        uploadPublicObject({
            key: `${prefix}/thumb.webp`,
            body: thumbResult,
            contentType: "image/webp",
        }),
    ]);
    await deleteObjectQuietly(job.rawKey);
    return {
        status: "ready",
        width: fullResult.info.width,
        height: fullResult.info.height,
        durationMs: null,
        blurhash,
        variants: { fullUrl, thumbUrl },
        errorMessage: null,
    };
}
//# sourceMappingURL=image.processor.js.map