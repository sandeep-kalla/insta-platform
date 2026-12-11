export const REQUEST_ID_HEADER = "x-request-id";
export function createLoggerOptions(serviceName) {
    const isDev = process.env.NODE_ENV !== "production";
    return {
        level: process.env.LOG_LEVEL ?? (isDev ? "debug" : "info"),
        base: { service: serviceName },
        redact: {
            paths: [
                "req.headers.authorization",
                "req.headers.cookie",
                "req.headers['x-internal-key']",
                "*.password",
                "*.refreshToken",
            ],
            censor: "[REDACTED]",
        },
        ...(isDev
            ? {
                transport: {
                    target: "pino-pretty",
                    options: {
                        colorize: true,
                        translateTime: "HH:MM:ss.l",
                        ignore: "pid,hostname",
                    },
                },
            }
            : {}),
    };
}
//# sourceMappingURL=index.js.map