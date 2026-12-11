import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import type { MediaVariants } from "@insta/contracts";

export const contentSchema = pgSchema("content");

export const mediaAssets = contentSchema.table(
  "media_assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id").notNull(),
    purpose: varchar("purpose", { length: 20 }).notNull(), // avatar | post | story | reel
    kind: varchar("kind", { length: 16 }).notNull(), // image | video
    status: varchar("status", { length: 20 }).notNull().default("pending"), // pending | processing | ready | failed
    mimeType: varchar("mime_type", { length: 64 }).notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    rawKey: text("raw_key").notNull(),
    width: integer("width"),
    height: integer("height"),
    durationMs: integer("duration_ms"),
    blurhash: varchar("blurhash", { length: 128 }),
    variants: jsonb("variants").$type<MediaVariants>().notNull().default({}),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("media_assets_owner_created_idx").on(table.ownerId, table.createdAt),
    index("media_assets_status_idx").on(table.status),
  ]
);

export const posts = contentSchema.table(
  "posts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    authorId: uuid("author_id").notNull(),
    kind: varchar("kind", { length: 16 }).notNull().default("post"), // post | reel
    caption: varchar("caption", { length: 2200 }).notNull().default(""),
    locationName: varchar("location_name", { length: 120 }),
    commentsDisabled: boolean("comments_disabled").notNull().default(false),
    likesCount: integer("likes_count").notNull().default(0),
    commentsCount: integer("comments_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("posts_author_created_idx").on(
      table.authorId,
      table.createdAt,
      table.id
    ),
    index("posts_kind_created_idx").on(table.kind, table.createdAt, table.id),
  ]
);

export const postMedia = contentSchema.table(
  "post_media",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    mediaId: uuid("media_id")
      .notNull()
      .references(() => mediaAssets.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.postId, table.mediaId] }),
    uniqueIndex("post_media_post_pos_uidx").on(table.postId, table.position),
  ]
);

export const postLikes = contentSchema.table(
  "post_likes",
  {
    userId: uuid("user_id").notNull(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.postId] }),
    index("post_likes_post_created_idx").on(table.postId, table.createdAt),
  ]
);

export const postBookmarks = contentSchema.table(
  "post_bookmarks",
  {
    userId: uuid("user_id").notNull(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.postId] }),
    index("post_bookmarks_user_created_idx").on(
      table.userId,
      table.createdAt,
      table.postId
    ),
  ]
);

export const comments = contentSchema.table(
  "comments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").notNull(),
    parentCommentId: uuid("parent_comment_id"),
    body: varchar("body", { length: 1000 }).notNull(),
    likesCount: integer("likes_count").notNull().default(0),
    repliesCount: integer("replies_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("comments_post_parent_created_idx").on(
      table.postId,
      table.parentCommentId,
      table.createdAt,
      table.id
    ),
    index("comments_parent_idx").on(table.parentCommentId),
  ]
);

export const hashtags = contentSchema.table(
  "hashtags",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tag: varchar("tag", { length: 64 }).notNull().unique(),
    postsCount: integer("posts_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("hashtags_posts_count_idx").on(table.postsCount)]
);

export const postHashtags = contentSchema.table(
  "post_hashtags",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    hashtagId: uuid("hashtag_id")
      .notNull()
      .references(() => hashtags.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.postId, table.hashtagId] }),
    index("post_hashtags_hashtag_post_idx").on(table.hashtagId, table.postId),
  ]
);

export const stories = contentSchema.table(
  "stories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    authorId: uuid("author_id").notNull(),
    mediaId: uuid("media_id")
      .notNull()
      .references(() => mediaAssets.id, { onDelete: "cascade" }),
    caption: varchar("caption", { length: 300 }),
    viewsCount: integer("views_count").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("stories_author_expires_idx").on(
      table.authorId,
      table.expiresAt,
      table.createdAt
    ),
  ]
);

export const storyViews = contentSchema.table(
  "story_views",
  {
    storyId: uuid("story_id")
      .notNull()
      .references(() => stories.id, { onDelete: "cascade" }),
    viewerId: uuid("viewer_id").notNull(),
    viewedAt: timestamp("viewed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.storyId, table.viewerId] }),
    index("story_views_story_viewed_idx").on(
      table.storyId,
      table.viewedAt,
      table.viewerId
    ),
  ]
);

export type MediaAssetRow = typeof mediaAssets.$inferSelect;
export type PostRow = typeof posts.$inferSelect;
export type CommentRow = typeof comments.$inferSelect;
export type StoryRow = typeof stories.$inferSelect;
export type StoryViewRow = typeof storyViews.$inferSelect;
export type HashtagRow = typeof hashtags.$inferSelect;
export type PostHashtagRow = typeof postHashtags.$inferSelect;

