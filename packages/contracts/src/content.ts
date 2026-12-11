import { z } from "zod";
import { PageInfoSchema } from "./common.js";
import { MediaKindSchema, MediaVariantsSchema } from "./media.js";
import { UserSummarySchema } from "./social.js";

export const PostKindSchema = z.enum(["post", "reel"]);

export const CreatePostRequestSchema = z.object({
  kind: PostKindSchema.default("post"),
  caption: z.string().trim().max(2200).default(""),
  locationName: z.string().trim().max(120).nullable().optional(),
  mediaIds: z.array(z.string().uuid()).min(1).max(10),
  commentsDisabled: z.boolean().default(false),
});

export const PostMediaItemSchema = z.object({
  id: z.string().uuid(),
  kind: MediaKindSchema,
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  durationMs: z.number().int().nullable(),
  blurhash: z.string().nullable(),
  variants: MediaVariantsSchema,
  position: z.number().int(),
});

export const RawPostSchema = z.object({
  id: z.string().uuid(),
  authorId: z.string().uuid(),
  kind: PostKindSchema,
  caption: z.string(),
  locationName: z.string().nullable(),
  commentsDisabled: z.boolean(),
  likesCount: z.number().int(),
  commentsCount: z.number().int(),
  media: z.array(PostMediaItemSchema),
  hashtags: z.array(z.string()),
  viewerHasLiked: z.boolean(),
  viewerHasSaved: z.boolean(),
  createdAt: z.string(),
});

export const PostViewSchema = RawPostSchema.omit({ authorId: true }).extend({
  author: UserSummarySchema,
});

export const PaginatedRawPostsResponseSchema = z.object({
  items: z.array(RawPostSchema),
  pageInfo: PageInfoSchema,
});

export const PaginatedPostsResponseSchema = z.object({
  items: z.array(PostViewSchema),
  pageInfo: PageInfoSchema,
});

export const ToggleReactionResponseSchema = z.object({
  active: z.boolean(),
  count: z.number().int(),
});

export const ToggleBookmarkResponseSchema = z.object({
  saved: z.boolean(),
});

export const CreateCommentRequestSchema = z.object({
  body: z.string().trim().min(1).max(1000),
  parentCommentId: z.string().uuid().optional(),
});

export const RawCommentSchema = z.object({
  id: z.string().uuid(),
  postId: z.string().uuid(),
  authorId: z.string().uuid(),
  parentCommentId: z.string().uuid().nullable(),
  body: z.string(),
  likesCount: z.number().int(),
  repliesCount: z.number().int(),
  createdAt: z.string(),
});

export const CommentViewSchema = RawCommentSchema.omit({
  authorId: true,
}).extend({
  author: UserSummarySchema,
});

export const PaginatedRawCommentsResponseSchema = z.object({
  items: z.array(RawCommentSchema),
  pageInfo: PageInfoSchema,
});

export const PaginatedCommentsResponseSchema = z.object({
  items: z.array(CommentViewSchema),
  pageInfo: PageInfoSchema,
});

export const CreateStoryRequestSchema = z.object({
  mediaId: z.string().uuid(),
  caption: z.string().trim().max(300).optional(),
});

export const RawStorySchema = z.object({
  id: z.string().uuid(),
  authorId: z.string().uuid(),
  caption: z.string().nullable(),
  media: PostMediaItemSchema,
  viewsCount: z.number().int(),
  viewerHasViewed: z.boolean(),
  expiresAt: z.string(),
  createdAt: z.string(),
});

export const StoryViewSchema = RawStorySchema.omit({ authorId: true }).extend({
  author: UserSummarySchema,
});

export const RawStoryViewerItemSchema = z.object({
  viewerId: z.string().uuid(),
  viewedAt: z.string(),
});

export const StoryViewerItemSchema = z.object({
  viewer: UserSummarySchema,
  viewedAt: z.string(),
});

export const PaginatedRawStoryViewersResponseSchema = z.object({
  items: z.array(RawStoryViewerItemSchema),
  pageInfo: PageInfoSchema,
});

export const PaginatedStoryViewersResponseSchema = z.object({
  items: z.array(StoryViewerItemSchema),
  pageInfo: PageInfoSchema,
});

export type PostKind = z.infer<typeof PostKindSchema>;
export type CreatePostRequest = z.infer<typeof CreatePostRequestSchema>;
export type PostMediaItem = z.infer<typeof PostMediaItemSchema>;
export type RawPost = z.infer<typeof RawPostSchema>;
export type PostView = z.infer<typeof PostViewSchema>;
export type PaginatedRawPostsResponse = z.infer<
  typeof PaginatedRawPostsResponseSchema
>;
export type PaginatedPostsResponse = z.infer<
  typeof PaginatedPostsResponseSchema
>;
export type ToggleReactionResponse = z.infer<
  typeof ToggleReactionResponseSchema
>;
export type ToggleBookmarkResponse = z.infer<
  typeof ToggleBookmarkResponseSchema
>;
export type CreateCommentRequest = z.infer<typeof CreateCommentRequestSchema>;
export type RawComment = z.infer<typeof RawCommentSchema>;
export type CommentView = z.infer<typeof CommentViewSchema>;
export type PaginatedRawCommentsResponse = z.infer<
  typeof PaginatedRawCommentsResponseSchema
>;
export type PaginatedCommentsResponse = z.infer<
  typeof PaginatedCommentsResponseSchema
>;
export type CreateStoryRequest = z.infer<typeof CreateStoryRequestSchema>;
export type RawStory = z.infer<typeof RawStorySchema>;
export type StoryView = z.infer<typeof StoryViewSchema>;
export type PaginatedRawStoryViewersResponse = z.infer<
  typeof PaginatedRawStoryViewersResponseSchema
>;
export type PaginatedStoryViewersResponse = z.infer<
  typeof PaginatedStoryViewersResponseSchema
>;