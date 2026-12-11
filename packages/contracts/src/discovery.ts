import { z } from "zod";
import { PageInfoSchema } from "./common.js";
import { PaginatedPostsResponseSchema, StoryViewSchema } from "./content.js";
import { UserSummarySchema } from "./social.js";
import { UnreadCountsSchema } from "./realtime.js";

export const StoryTrayItemSchema = z.object({
  author: UserSummarySchema,
  stories: z.array(StoryViewSchema),
  hasUnviewed: z.boolean(),
  latestCreatedAt: z.string(),
});

export const HomeFeedResponseSchema = z.object({
  storiesTray: z.array(StoryTrayItemSchema),
  feed: PaginatedPostsResponseSchema,
  unreadCounts: UnreadCountsSchema,
});

export const FeedIdsResponseSchema = z.object({
  postIds: z.array(z.string().uuid()),
  pageInfo: PageInfoSchema,
});

export const HashtagSearchItemSchema = z.object({
  id: z.string().uuid(),
  tag: z.string(),
  postsCount: z.number().int(),
});

export const SearchResponseSchema = z.object({
  users: z.array(UserSummarySchema),
  hashtags: z.array(HashtagSearchItemSchema),
});

export type StoryTrayItem = z.infer<typeof StoryTrayItemSchema>;
export type HomeFeedResponse = z.infer<typeof HomeFeedResponseSchema>;
export type FeedIdsResponse = z.infer<typeof FeedIdsResponseSchema>;
export type HashtagSearchItem = z.infer<typeof HashtagSearchItemSchema>;
export type SearchResponse = z.infer<typeof SearchResponseSchema>;