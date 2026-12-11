import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { deleteObjectQuietly, downloadObjectBuffer, uploadPublicObject, } from "../lib/s3.js";
import { computeBlurhash } from "./image.processor.js";
const execFileAsync = promisify(execFile);
async function probeVideo(filePath) {
    const { stdout } = await execFileAsync("ffprobe", [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=width,height:format=duration",
        "-of",
        "json",
        filePath,
    ]);
    const parsed = JSON.parse(stdout);
    const stream = parsed.streams?.[0];
    const durationSec = parsed.format?.duration
        ? Number.parseFloat(parsed.format.duration)
        : Number.NaN;
    return {
        width: stream?.width ?? null,
        height: stream?.height ?? null,
        durationMs: Number.isFinite(durationSec)
            ? Math.round(durationSec * 1000)
            : null,
    };
}
export async function processVideoJob(job) {
    const workDir = await mkdtemp(join(tmpdir(), `insta-video-${job.mediaId}-`));
    try {
        const rawBuffer = await downloadObjectBuffer(job.rawKey);
        const inputPath = join(workDir, "input.mp4");
        const posterPath = join(workDir, "poster.jpg");
        const hlsDir = join(workDir, "hls");
        await writeFile(inputPath, rawBuffer);
        const probe = await probeVideo(inputPath);
        // 1. Extract poster frame at 0.5s (fallback to 0s for ultra-short clips)
        await execFileAsync("ffmpeg", [
            "-y",
            "-i",
            inputPath,
            "-ss",
            "00:00:00.2",
            "-vframes",
            "1",
            "-q:v",
            "2",
            posterPath,
        ]);
        const posterRaw = await readFile(posterPath);
        const thumbWebp = await sharp(posterRaw)
            .resize({ width: 480, withoutEnlargement: true })
            .webp({ quality: 78 })
            .toBuffer();
        const blurhash = await computeBlurhash(thumbWebp);
        // 2. Transcode to HLS (H.264 + AAC, 4s segments, max 1080px wide)
        await execFileAsync("mkdir", ["-p", hlsDir]);
        await execFileAsync("ffmpeg", [
            "-y",
            "-i",
            inputPath,
            "-vf",
            "scale='min(1080,iw)':-2",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-threads",
            "1",
            "-crf",
            "24",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-hls_time",
            "4",
            "-hls_playlist_type",
            "vod",
            "-hls_segment_filename",
            join(hlsDir, "seg_%03d.ts"),
            join(hlsDir, "index.m3u8"),
        ]);
        const prefix = `public/${job.ownerId}/${job.mediaId}`;
        const thumbUrl = await uploadPublicObject({
            key: `${prefix}/thumb.webp`,
            body: thumbWebp,
            contentType: "image/webp",
        });
        const hlsFiles = await readdir(hlsDir);
        let hlsPlaylistUrl = "";
        for (const file of hlsFiles) {
            const body = await readFile(join(hlsDir, file));
            const isPlaylist = file.endsWith(".m3u8");
            const url = await uploadPublicObject({
                key: `${prefix}/hls/${file}`,
                body,
                contentType: isPlaylist
                    ? "application/vnd.apple.mpegurl"
                    : "video/MP2T",
            });
            if (isPlaylist)
                hlsPlaylistUrl = url;
        }
        await deleteObjectQuietly(job.rawKey);
        return {
            status: "ready",
            width: probe.width,
            height: probe.height,
            durationMs: probe.durationMs,
            blurhash,
            variants: { thumbUrl, hlsPlaylistUrl },
            errorMessage: null,
        };
    }
    finally {
        await rm(workDir, { recursive: true, force: true });
    }
}
//# sourceMappingURL=video.processor.js.map