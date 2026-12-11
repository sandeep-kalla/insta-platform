import type {
  PaginatedRawPostsResponse,
  PostKind,
  SearchResponse,
} from "@insta/contracts";
import { downstream } from "../lib/clients.js";
import { redis } from "../lib/redis.js";

export async function getExploreFeed(params: {
  kind?: PostKind;
  limit: number;
  cursor?: string;
  viewerId?: string;
  requestId?: string;
}): Promise<PaginatedRawPostsResponse> {
  // Short-lived cache for anonymous page-1 Explore/Reels bursts
  const cacheKey =
    !params.viewerId && !params.cursor
      ? `explore:p1:${params.kind ?? "all"}:${params.limit}`
      : null;

  if (cacheKey) {
    const cached = await redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as PaginatedRawPostsResponse;
    }
  }

  const page = await downstream.getExplorePosts(params, params.requestId);

  if (cacheKey) {
    await redis.set(cacheKey, JSON.stringify(page), "EX", 20);
  }

  return page;
}

export async function searchDiscovery(params: {
  q: string;
  limit: number;
  viewerId?: string;
  requestId?: string;
}): Promise<SearchResponse> {
  const [usersRes, hashtagsRes] = await Promise.all([
    downstream.searchUsers(
      params.q,
      params.limit,
      params.viewerId,
      params.requestId
    ),
    downstream.searchHashtags(params.q, params.limit, params.requestId),
  ]);

  return {
    users: usersRes.users,
    hashtags: hashtagsRes.hashtags,
  };
}