import { Errors } from "@insta/shared-errors";
export function encodeCursor(createdAt, id) {
    return Buffer.from(JSON.stringify({ t: createdAt.toISOString(), i: id })).toString("base64url");
}
export function decodeCursor(raw) {
    try {
        const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
        if (typeof parsed.t !== "string" || typeof parsed.i !== "string") {
            throw new Error("Invalid shape");
        }
        const createdAt = new Date(parsed.t);
        if (Number.isNaN(createdAt.getTime())) {
            throw new Error("Invalid timestamp");
        }
        return { createdAt, id: parsed.i };
    }
    catch {
        throw Errors.badRequest("Invalid pagination cursor");
    }
}
//# sourceMappingURL=cursor.js.map