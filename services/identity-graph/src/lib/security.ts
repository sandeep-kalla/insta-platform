import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { SignJWT } from "jose";
import { env } from "../env.js";

const accessSecretKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);

export async function hashPassword(plain: string): Promise<string> {
  return hash(plain, {
    memoryCost: 19456, // 19 MiB (OWASP Argon2id baseline)
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(
  storedHash: string,
  plain: string
): Promise<boolean> {
  try {
    return await verify(storedHash, plain);
  } catch {
    return false;
  }
}

export function generateOpaqueToken(): { raw: string; hash: string } {
  const raw = randomBytes(48).toString("base64url");
  const tokenHash = hashOpaqueToken(raw);
  return { raw, hash: tokenHash };
}

export function hashOpaqueToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export async function signAccessToken(payload: {
  userId: string;
  handle: string;
}): Promise<string> {
  return new SignJWT({ handle: payload.handle })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.userId)
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime(`${env.JWT_ACCESS_TTL_SECONDS}s`)
    .sign(accessSecretKey);
}

export function safeCompareKey(incoming: string, expected: string): boolean {
  const a = Buffer.from(incoming);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}