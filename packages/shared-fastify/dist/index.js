import { randomUUID } from "node:crypto";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import swagger from "@fastify/swagger";
import Fastify, {} from "fastify";
import { hasZodFastifySchemaValidationErrors, jsonSchemaTransform, serializerCompiler, validatorCompiler, } from "fastify-type-provider-zod";
import { AppError } from "@insta/shared-errors";
import { createLoggerOptions, REQUEST_ID_HEADER } from "@insta/shared-logger";
export async function createFastifyApp(opts) {
    const app = Fastify({
        logger: createLoggerOptions(opts.serviceName),
        requestIdHeader: REQUEST_ID_HEADER,
        genReqId: (req) => {
            const incoming = req.headers[REQUEST_ID_HEADER];
            return typeof incoming === "string" && incoming.length > 0
                ? incoming
                : randomUUID();
        },
        trustProxy: true,
    });
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    await app.register(helmet, { contentSecurityPolicy: false });
    await app.register(cors, {
        origin: opts.corsOrigin ?? true,
        credentials: true,
    });
    if (opts.enableSwagger ?? process.env.NODE_ENV !== "production") {
        await app.register(swagger, {
            openapi: {
                openapi: "3.1.0",
                info: {
                    title: opts.serviceName,
                    version: "1.0.0",
                },
                components: {
                    securitySchemes: {
                        bearerAuth: {
                            type: "http",
                            scheme: "bearer",
                            bearerFormat: "JWT",
                        },
                    },
                },
            },
            transform: jsonSchemaTransform,
        });
    }
    // Always echo X-Request-Id back to caller
    app.addHook("onSend", async (request, reply) => {
        reply.header(REQUEST_ID_HEADER, request.id);
    });
    // Unified production error handler
    app.setErrorHandler((error, request, reply) => {
        if (hasZodFastifySchemaValidationErrors(error)) {
            return reply.status(400).send({
                error: {
                    code: "VALIDATION_ERROR",
                    message: "Request validation failed",
                    requestId: request.id,
                    details: error.validation.map((v) => ({
                        path: v.instancePath,
                        message: v.message,
                    })),
                },
            });
        }
        if (error instanceof AppError) {
            if (error.statusCode >= 500) {
                request.log.error({ err: error }, error.message);
            }
            return reply.status(error.statusCode).send({
                error: {
                    code: error.code,
                    message: error.message,
                    requestId: request.id,
                    ...(error.details !== undefined ? { details: error.details } : {}),
                },
            });
        }
        request.log.error({ err: error }, "Unhandled error");
        return reply.status(500).send({
            error: {
                code: "INTERNAL_SERVER_ERROR",
                message: "An unexpected error occurred",
                requestId: request.id,
            },
        });
    });
    // Liveness & readiness probes
    app.get("/healthz", async () => ({
        status: "ok",
        service: opts.serviceName,
        timestamp: new Date().toISOString(),
    }));
    app.get("/readyz", async (_req, reply) => {
        const healthy = opts.readinessCheck ? await opts.readinessCheck() : true;
        return reply.status(healthy ? 200 : 503).send({
            status: healthy ? "ok" : "degraded",
            service: opts.serviceName,
            timestamp: new Date().toISOString(),
        });
    });
    return app.withTypeProvider();
}
export function registerGracefulShutdown(app, cleanup) {
    let shuttingDown = false;
    const shutdown = async (signal) => {
        if (shuttingDown)
            return;
        shuttingDown = true;
        app.log.info({ signal }, "Shutting down gracefully...");
        try {
            await app.close();
            if (cleanup)
                await cleanup();
            process.exit(0);
        }
        catch (err) {
            app.log.error({ err }, "Error during graceful shutdown");
            process.exit(1);
        }
    };
    process.on("SIGINT", () => void shutdown("SIGINT"));
    process.on("SIGTERM", () => void shutdown("SIGTERM"));
}
//# sourceMappingURL=index.js.map