import { z } from "zod";
import { CursorPaginationQuerySchema, HomeFeedResponseSchema, PaginatedPostsResponseSchema, PostKindSchema, SearchResponseSchema, } from "@insta/contracts";
import { contentClient } from "../lib/content-client.js";
import { feedClient } from "../lib/feed-client.js";
import { hydratePosts, hydrateStories } from "../lib/hydrate.js";
import { identityClient } from "../lib/identity-client.js";
import { optionalAuth, requireAuth } from "../plugins/auth.js";
import { realtimeClient } from "../lib/realtime-client.js";
async function buildStoriesTray(viewerId, requestId) {
    const meta = { requestId };
    const { followingIds, celebrityFollowingIds } = await identityClient.getFollowingPartition(viewerId, meta);
    const authorIds = [
        viewerId,
        ...followingIds,
        ...celebrityFollowingIds,
    ].slice(0, 200);
    const { items: rawStories } = await contentClient.getActiveStoriesByAuthors(authorIds, meta, viewerId);
    if (rawStories.length === 0)
        return [];
    const hydrated = await hydrateStories(rawStories, requestId);
    const grouped = new Map();
    for (const story of hydrated) {
        const existing = grouped.get(story.author.id);
        if (!existing) {
            grouped.set(story.author.id, {
                author: story.author,
                stories: [story],
                hasUnviewed: !story.viewerHasViewed,
                latestCreatedAt: story.createdAt,
            });
        }
        else {
            existing.stories.push(story);
            if (!story.viewerHasViewed)
                existing.hasUnviewed = true;
            if (story.createdAt > existing.latestCreatedAt) {
                existing.latestCreatedAt = story.createdAt;
            }
        }
    }
    // Order: viewer's own story first -> unviewed rings -> viewed rings (newest first)
    return [...grouped.values()].sort((a, b) => {
        if (a.author.id === viewerId)
            return -1;
        if (b.author.id === viewerId)
            return 1;
        if (a.hasUnviewed !== b.hasUnviewed)
            return a.hasUnviewed ? -1 : 1;
        return b.latestCreatedAt.localeCompare(a.latestCreatedAt);
    });
}
export async function feedRoutes(app) {
    // Primary BFF screen aggregator: Stories Tray + Home Feed in one request
    app.get("/v1/home", {
        preHandler: [requireAuth],
        schema: {
            tags: ["Feed"],
            security: [{ bearerAuth: [] }],
            querystring: CursorPaginationQuerySchema,
            response: { 200: HomeFeedResponseSchema },
        },
    }, async (request) => {
        const viewerId = request.authUser.userId;
        const meta = { requestId: request.id };
        const includeStories = !request.query.cursor;
        const [feedPage, storiesTray, unreadCounts] = await Promise.all([
            feedClient.getHomeFeedIds(viewerId, request.query, meta),
            includeStories
                ? buildStoriesTray(viewerId, request.id)
                : Promise.resolve([]),
            realtimeClient
                .getUnreadCounts(viewerId, meta)
                .catch(() => ({ notifications: 0, messages: 0 })),
        ]);
        const rawPosts = await contentClient.getPostsBatch(feedPage.postIds, meta, viewerId);
        const hydratedPosts = await hydratePosts(rawPosts, request.id);
        return {
            storiesTray,
            feed: {
                items: hydratedPosts,
                pageInfo: feedPage.pageInfo,
            },
            unreadCounts,
        };
    });
    app.get("/v1/explore", {
        preHandler: [optionalAuth],
        schema: {
            tags: ["Discovery"],
            querystring: CursorPaginationQuerySchema.extend({
                kind: PostKindSchema.optional(),
            }),
            response: { 200: PaginatedPostsResponseSchema },
        },
    }, async (request) => {
        const viewerId = request.authUser?.userId;
        const meta = { requestId: request.id };
        const [page, blockedIds] = await Promise.all([
            feedClient.getExplore({ ...request.query, viewerId }, meta),
            viewerId
                ? identityClient.getBlockedIds(viewerId, meta)
                : Promise.resolve([]),
        ]);
        const blockedSet = new Set(blockedIds);
        const hydrated = await hydratePosts(page.items, request.id);
        const visible = hydrated.filter((p) => !blockedSet.has(p.author.id) &&
            (!p.author.isPrivate || p.author.id === viewerId));
        return { items: visible, pageInfo: page.pageInfo };
    });
    app.get("/v1/reels", {
        preHandler: [optionalAuth],
        schema: {
            tags: ["Discovery"],
            querystring: CursorPaginationQuerySchema,
            response: { 200: PaginatedPostsResponseSchema },
        },
    }, async (request) => {
        const viewerId = request.authUser?.userId;
        const meta = { requestId: request.id };
        const [page, blockedIds] = await Promise.all([
            feedClient.getExplore({ ...request.query, kind: "reel", viewerId }, meta),
            viewerId
                ? identityClient.getBlockedIds(viewerId, meta)
                : Promise.resolve([]),
        ]);
        const blockedSet = new Set(blockedIds);
        const hydrated = await hydratePosts(page.items, request.id);
        const visible = hydrated.filter((p) => !blockedSet.has(p.author.id) &&
            (!p.author.isPrivate || p.author.id === viewerId));
        return { items: visible, pageInfo: page.pageInfo };
    });
    app.get("/v1/search", {
        preHandler: [optionalAuth],
        schema: {
            tags: ["Discovery"],
            querystring: z.object({
                q: z.string().trim().min(1).max(64),
                limit: z.coerce.number().int().min(1).max(30).default(15),
            }),
            response: { 200: SearchResponseSchema },
        },
    }, async (request) => feedClient.search({
        q: request.query.q,
        limit: request.query.limit,
        viewerId: request.authUser?.userId,
    }, { requestId: request.id }));
}
//# sourceMappingURL=feed.routes.js.map