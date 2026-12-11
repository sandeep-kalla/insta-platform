import { UnrecoverableError, Worker } from "bullmq";
import { Redis } from "ioredis";
import pino from "pino";
import type { MediaProcessJobData } from "@insta/contracts";
import { createLoggerOptions } from "@insta/shared-logger";
import { env } from "./env.js";
import { reportMediaResult } from "./lib/content-callback.js";
import { processImageJob } from "./processors/image.processor.js";
import { processVideoJob } from "./processors/video.processor.js";

const logger = pino(createLoggerOptions("media-worker"));

// BullMQ workers require maxRetriesPerRequest: null
const workerConnection = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
});

const worker = new Worker<MediaProcessJobData>(
  "media-processing",
  async (job) => {
    const { mediaId, kind } = job.data;
    logger.info({ jobId: job.id, mediaId, kind }, "Processing media job");

    try {
      const result =
        kind === "video"
          ? await processVideoJob(job.data)
          : await processImageJob(job.data);

      await reportMediaResult(mediaId, result);
      logger.info({ mediaId, variants: result.variants }, "Media ready");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Unknown media processing error";
      logger.error({ err, mediaId, attempt: job.attemptsMade + 1 }, "Job failed");

      // Report permanent failure on final retry or unrecoverable input error
      const isFinalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
      if (isFinalAttempt || err instanceof UnrecoverableError) {
        await reportMediaResult(mediaId, {
          status: "failed",
          errorMessage: message,
        }).catch((reportErr) =>
          logger.error({ err: reportErr, mediaId }, "Failed to report failure")
        );
      }
      throw err;
    }
  },
  {
    connection: workerConnection,
    concurrency: Number(process.env.MEDIA_WORKER_CONCURRENCY ?? 1), // Friendly to 16 GB / non-GPU laptop when FFmpeg runs
  }
);

worker.on("error", (err) => {
  logger.error({ err }, "Worker connection error");
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Stopping media-worker...");
  await worker.close();
  await workerConnection.quit();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

logger.info("media-worker listening on queue 'media-processing'");