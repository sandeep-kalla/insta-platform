import { randomUUID } from "node:crypto";
import { and, eq, isNull, or } from "drizzle-orm";
import type {
  AuthResponse,
  LoginRequest,
  RefreshRequest,
  RegisterRequest,
} from "@insta/contracts";
import { Errors } from "@insta/shared-errors";
import { db } from "../db/index.js";
import { refreshTokens, users, type UserRow } from "../db/schema.js";
import { env } from "../env.js";
import {
  generateOpaqueToken,
  hashOpaqueToken,
  hashPassword,
  signAccessToken,
  verifyPassword,
} from "../lib/security.js";
import { toMeProfile } from "./user.service.js";

function refreshExpiryDate(): Date {
  return new Date(Date.now() + env.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);
}

async function issueSessionTokens(
  user: UserRow,
  meta: { deviceName?: string; ipAddress?: string; familyId?: string }
): Promise<AuthResponse> {
  const familyId = meta.familyId ?? randomUUID();
  const { raw: rawRefresh, hash: tokenHash } = generateOpaqueToken();

  await db.insert(refreshTokens).values({
    userId: user.id,
    familyId,
    tokenHash,
    deviceName: meta.deviceName ?? null,
    ipAddress: meta.ipAddress ?? null,
    expiresAt: refreshExpiryDate(),
  });

  const accessToken = await signAccessToken({
    userId: user.id,
    handle: user.handle,
  });

  return {
    user: toMeProfile(user),
    tokens: {
      accessToken,
      refreshToken: rawRefresh,
      expiresInSeconds: env.JWT_ACCESS_TTL_SECONDS,
    },
  };
}

export async function registerUser(
  input: RegisterRequest,
  ipAddress?: string
): Promise<AuthResponse> {
  const existing = await db
    .select({ id: users.id, handle: users.handle, email: users.email })
    .from(users)
    .where(or(eq(users.handle, input.handle), eq(users.email, input.email)))
    .limit(1);

  if (existing[0]) {
    const field = existing[0].email === input.email ? "Email" : "Handle";
    throw Errors.conflict(`${field} is already taken`);
  }

  const passwordHash = await hashPassword(input.password);

  const [created] = await db
    .insert(users)
    .values({
      handle: input.handle,
      email: input.email,
      passwordHash,
      displayName: input.displayName,
    })
    .returning();

  if (!created) {
    throw Errors.badRequest("Could not create user");
  }

  return issueSessionTokens(created, {
    deviceName: input.deviceName,
    ipAddress,
  });
}

export async function loginUser(
  input: LoginRequest,
  ipAddress?: string
): Promise<AuthResponse> {
  const normalized = input.identifier.toLowerCase();

  const [user] = await db
    .select()
    .from(users)
    .where(or(eq(users.handle, normalized), eq(users.email, normalized)))
    .limit(1);

  // Constant generic error prevents account enumeration
  if (!user) {
    throw Errors.unauthorized("Invalid credentials");
  }

  const valid = await verifyPassword(user.passwordHash, input.password);
  if (!valid) {
    throw Errors.unauthorized("Invalid credentials");
  }

  return issueSessionTokens(user, {
    deviceName: input.deviceName,
    ipAddress,
  });
}

export async function rotateRefreshToken(
  input: RefreshRequest,
  ipAddress?: string
): Promise<AuthResponse> {
  const incomingHash = hashOpaqueToken(input.refreshToken);
  const now = new Date();

  const [existing] = await db
    .select()
    .from(refreshTokens)
    .where(eq(refreshTokens.tokenHash, incomingHash))
    .limit(1);

  if (!existing) {
    throw Errors.unauthorized("Invalid refresh token");
  }

  // Reuse detection: an already-rotated or revoked token was replayed
  if (existing.revokedAt !== null) {
    await db
      .update(refreshTokens)
      .set({ revokedAt: now })
      .where(
        and(
          eq(refreshTokens.familyId, existing.familyId),
          isNull(refreshTokens.revokedAt)
        )
      );
    throw Errors.unauthorized(
      "Refresh token reuse detected. Session revoked; please log in again."
    );
  }

  if (existing.expiresAt <= now) {
    throw Errors.unauthorized("Refresh token expired");
  }

  const { raw: nextRaw, hash: nextHash } = generateOpaqueToken();

  // Atomic rotation inside a transaction prevents double-spend races
  const rotated = await db.transaction(async (tx) => {
    const [nextRow] = await tx
      .insert(refreshTokens)
      .values({
        userId: existing.userId,
        familyId: existing.familyId,
        tokenHash: nextHash,
        deviceName: input.deviceName ?? existing.deviceName,
        ipAddress: ipAddress ?? existing.ipAddress,
        expiresAt: refreshExpiryDate(),
      })
      .returning({ id: refreshTokens.id });

    if (!nextRow) {
      throw Errors.unauthorized("Failed to rotate session");
    }

    const updatedOld = await tx
      .update(refreshTokens)
      .set({
        revokedAt: now,
        replacedById: nextRow.id,
      })
      .where(
        and(eq(refreshTokens.id, existing.id), isNull(refreshTokens.revokedAt))
      )
      .returning({ id: refreshTokens.id });

    if (updatedOld.length === 0) {
      // Concurrent rotation lost the race: kill the entire family
      await tx
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(refreshTokens.familyId, existing.familyId),
            isNull(refreshTokens.revokedAt)
          )
        );
      throw Errors.unauthorized(
        "Session invalidated due to concurrent refresh"
      );
    }

    const [user] = await tx
      .select()
      .from(users)
      .where(eq(users.id, existing.userId))
      .limit(1);

    if (!user) throw Errors.unauthorized("User no longer exists");
    return user;
  });

  const accessToken = await signAccessToken({
    userId: rotated.id,
    handle: rotated.handle,
  });

  return {
    user: toMeProfile(rotated),
    tokens: {
      accessToken,
      refreshToken: nextRaw,
      expiresInSeconds: env.JWT_ACCESS_TTL_SECONDS,
    },
  };
}

export async function logoutSession(
  userId: string,
  rawRefreshToken: string
): Promise<void> {
  const tokenHash = hashOpaqueToken(rawRefreshToken);

  const [token] = await db
    .select({ familyId: refreshTokens.familyId, userId: refreshTokens.userId })
    .from(refreshTokens)
    .where(eq(refreshTokens.tokenHash, tokenHash))
    .limit(1);

  if (!token || token.userId !== userId) {
    return; // Idempotent logout
  }

  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(refreshTokens.familyId, token.familyId),
        isNull(refreshTokens.revokedAt)
      )
    );
}