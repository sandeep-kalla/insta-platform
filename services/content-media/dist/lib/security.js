import { timingSafeEqual } from "node:crypto";
export function safeCompareKey(incoming, expected) {
    const a = Buffer.from(incoming);
    const b = Buffer.from(expected);
    if (a.length !== b.length)
        return false;
    return timingSafeEqual(a, b);
}
//# sourceMappingURL=security.js.map