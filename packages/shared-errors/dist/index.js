export class AppError extends Error {
    statusCode;
    code;
    details;
    constructor(code, message, statusCode, details) {
        super(message);
        this.name = "AppError";
        this.code = code;
        this.statusCode = statusCode;
        this.details = details;
    }
}
export const Errors = {
    badRequest: (message, details) => new AppError("BAD_REQUEST", message, 400, details),
    unauthorized: (message = "Authentication required") => new AppError("UNAUTHORIZED", message, 401),
    forbidden: (message = "You do not have permission to perform this action") => new AppError("FORBIDDEN", message, 403),
    notFound: (resource = "Resource") => new AppError("NOT_FOUND", `${resource} not found`, 404),
    conflict: (message, details) => new AppError("CONFLICT", message, 409, details),
    rateLimited: (message = "Too many requests, slow down") => new AppError("RATE_LIMITED", message, 429),
    unavailable: (message = "Downstream service temporarily unavailable") => new AppError("SERVICE_UNAVAILABLE", message, 503),
};
//# sourceMappingURL=index.js.map