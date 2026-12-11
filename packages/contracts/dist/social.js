import { z } from "zod";
import { PageInfoSchema } from "./common.js";
import { UserProfileSchema } from "./identity.js";
export const RelationshipSchema = z.object({
    isFollowing: z.boolean(),
    isFollowedBy: z.boolean(),
    followRequestSent: z.boolean(),
    followRequestReceived: z.boolean(),
    isBlocked: z.boolean(),
});
export const ProfileViewSchema = z.object({
    profile: UserProfileSchema,
    relationship: RelationshipSchema.nullable(),
});
export const FollowActionResponseSchema = z.object({
    status: z.enum(["following", "requested", "not_following"]),
    followersCount: z.number().int(),
});
export const UserSummarySchema = z.object({
    id: z.string().uuid(),
    handle: z.string(),
    displayName: z.string(),
    avatarUrl: z.string().nullable(),
    isVerified: z.boolean(),
    isPrivate: z.boolean(),
});
export const PaginatedUsersResponseSchema = z.object({
    items: z.array(UserSummarySchema),
    pageInfo: PageInfoSchema,
});
export const FollowRequestItemSchema = z.object({
    requester: UserSummarySchema,
    createdAt: z.string(),
});
export const PaginatedFollowRequestsResponseSchema = z.object({
    items: z.array(FollowRequestItemSchema),
    pageInfo: PageInfoSchema,
});
export const SetAvatarRequestSchema = z.object({
    mediaId: z.string().uuid(),
});
//# sourceMappingURL=social.js.map