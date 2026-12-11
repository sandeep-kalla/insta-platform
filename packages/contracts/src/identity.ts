import { z } from "zod";

export const HandleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(30)
  .regex(
    /^[a-z0-9._]+$/,
    "Handle can only contain lowercase letters, numbers, dots, and underscores"
  );

export const RegisterRequestSchema = z.object({
  handle: HandleSchema,
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(1).max(60),
  deviceName: z.string().trim().max(120).optional(),
});

export const LoginRequestSchema = z.object({
  identifier: z.string().trim().min(3).max(255), // handle or email
  password: z.string().min(1).max(128),
  deviceName: z.string().trim().max(120).optional(),
});

export const RefreshRequestSchema = z.object({
  refreshToken: z.string().min(20),
  deviceName: z.string().trim().max(120).optional(),
});

export const LogoutRequestSchema = z.object({
  refreshToken: z.string().min(20),
});

export const AuthTokensSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresInSeconds: z.number().int(),
});

export const UserProfileSchema = z.object({
  id: z.string().uuid(),
  handle: z.string(),
  displayName: z.string(),
  bio: z.string(),
  websiteUrl: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  isPrivate: z.boolean(),
  isVerified: z.boolean(),
  followersCount: z.number().int(),
  followingCount: z.number().int(),
  postsCount: z.number().int(),
  createdAt: z.string(),
});

export const MeProfileSchema = UserProfileSchema.extend({
  email: z.string().email(),
});

export const AuthResponseSchema = z.object({
  user: MeProfileSchema,
  tokens: AuthTokensSchema,
});

export const UpdateProfileRequestSchema = z
  .object({
    displayName: z.string().trim().min(1).max(60).optional(),
    bio: z.string().trim().max(160).optional(),
    websiteUrl: z.string().trim().url().max(255).nullable().optional(),
    isPrivate: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one profile field must be provided",
  });

export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;
export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type RefreshRequest = z.infer<typeof RefreshRequestSchema>;
export type LogoutRequest = z.infer<typeof LogoutRequestSchema>;
export type AuthTokens = z.infer<typeof AuthTokensSchema>;
export type UserProfile = z.infer<typeof UserProfileSchema>;
export type MeProfile = z.infer<typeof MeProfileSchema>;
export type AuthResponse = z.infer<typeof AuthResponseSchema>;
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;