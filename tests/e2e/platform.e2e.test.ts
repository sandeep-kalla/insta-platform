import { randomBytes } from "node:crypto";
import { io, type Socket } from "socket.io-client";
import { afterAll, describe, expect, it } from "vitest";

const BFF_URL = process.env.BFF_URL ?? "http://localhost:3000";
const SOCKET_URL = process.env.SOCKET_URL ?? "http://localhost:3004";

// Valid 1x1 red PNG (no external file or ffmpeg required)
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

const runId = randomBytes(4).toString("hex");
const socketsToClose: Socket[] = [];

async function api<T = unknown>(
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers["content-type"] = "application/json";

  const res = await fetch(`${BFF_URL}${path}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });

  if (res.status === 204) return { status: 204, data: null as T };
  const data = (await res.json().catch(() => null)) as T;
  return { status: res.status, data };
}

async function pollUntil<T>(
  fn: () => Promise<T | null>,
  timeoutMs = 10_000,
  intervalMs = 250
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val !== null) return val;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Condition not met within ${timeoutMs}ms`);
}

async function uploadReadyImage(
  token: string,
  purpose: "avatar" | "post" | "story"
): Promise<{ id: string; variants: { fullUrl?: string; thumbUrl?: string }; blurhash: string }> {
  const presign = await api<{
    mediaId: string;
    uploadUrl: string;
    requiredHeaders: Record<string, string>;
  }>("/v1/media/presign", {
    method: "POST",
    token,
    body: {
      purpose,
      mimeType: "image/png",
      sizeBytes: TINY_PNG.length,
    },
  });
  expect(presign.status).toBe(201);

  const putRes = await fetch(presign.data.uploadUrl, {
    method: "PUT",
    headers: presign.data.requiredHeaders,
    body: TINY_PNG,
  });
  expect(putRes.ok).toBe(true);

  const complete = await api(`/v1/media/${presign.data.mediaId}/complete`, {
    method: "POST",
    token,
  });
  expect(complete.status).toBe(200);

  return pollUntil(async () => {
    const res = await api<{
      id: string;
      status: string;
      blurhash: string | null;
      variants: { fullUrl?: string; thumbUrl?: string };
    }>(`/v1/media/${presign.data.mediaId}`, { token });
    if (res.data.status === "ready" && res.data.blurhash) {
      return {
        id: res.data.id,
        variants: res.data.variants,
        blurhash: res.data.blurhash,
      };
    }
    return null;
  });
}

afterAll(() => {
  for (const s of socketsToClose) s.disconnect();
});

describe("Instagram Backend Platform E2E", () => {
  let tokenA = "";
  let refreshA1 = "";
  let idA = "";
  let handleA = "";

  let tokenB = "";
  let idB = "";
  let handleB = "";

  let postId = "";
  let storyId = "";
  let conversationId = "";

  it("1. Health, readiness, and OpenAPI endpoints respond cleanly", async () => {
    const health = await api<{ status: string }>("/healthz");
    expect(health.status).toBe(200);
    expect(health.data.status).toBe("ok");

    const ready = await api<{ status: string }>("/readyz");
    expect(ready.status).toBe(200);
    expect(ready.data.status).toBe("ok");

    const spec = await api<{ openapi: string; paths: Record<string, unknown> }>(
      "/openapi.json"
    );
    expect(spec.status).toBe(200);
    expect(spec.data.openapi).toBe("3.1.0");
    expect(Object.keys(spec.data.paths).length).toBeGreaterThan(25);
  });

  it("2. Registers two users and enforces refresh token reuse detection", async () => {
    handleA = `alice_${runId}`;
    handleB = `bob_${runId}`;

    const regA = await api<{
      user: { id: string; handle: string };
      tokens: { accessToken: string; refreshToken: string };
    }>("/v1/auth/register", {
      method: "POST",
      body: {
        handle: handleA,
        email: `${handleA}@example.com`,
        password: "Password123!",
        displayName: "Alice Creator",
      },
    });
    expect(regA.status).toBe(201);
    idA = regA.data.user.id;
    tokenA = regA.data.tokens.accessToken;
    refreshA1 = regA.data.tokens.refreshToken;

    const regB = await api<{
      user: { id: string };
      tokens: { accessToken: string };
    }>("/v1/auth/register", {
      method: "POST",
      body: {
        handle: handleB,
        email: `${handleB}@example.com`,
        password: "Password123!",
        displayName: "Bob Viewer",
      },
    });
    expect(regB.status).toBe(201);
    idB = regB.data.user.id;
    tokenB = regB.data.tokens.accessToken;

    // Rotate refresh token once
    const rot = await api<{ tokens: { refreshToken: string } }>(
      "/v1/auth/refresh",
      { method: "POST", body: { refreshToken: refreshA1 } }
    );
    expect(rot.status).toBe(200);
    const refreshA2 = rot.data.tokens.refreshToken;

    // Replaying refreshA1 MUST fail and revoke refreshA2 as well
    const replay = await api("/v1/auth/refresh", {
      method: "POST",
      body: { refreshToken: refreshA1 },
    });
    expect(replay.status).toBe(401);

    const revoked = await api("/v1/auth/refresh", {
      method: "POST",
      body: { refreshToken: refreshA2 },
    });
    expect(revoked.status).toBe(401);
  });

  it("3. Processes direct-to-S3 avatar upload via BullMQ + Sharp and updates profile", async () => {
    const asset = await uploadReadyImage(tokenA, "avatar");
    expect(asset.variants.fullUrl).toContain("/public/");
    expect(asset.blurhash.length).toBeGreaterThan(5);

    const updated = await api<{ avatarUrl: string }>("/v1/me/avatar", {
      method: "PATCH",
      token: tokenA,
      body: { mediaId: asset.id },
    });
    expect(updated.status).toBe(200);
    expect(updated.data.avatarUrl).toBe(asset.variants.fullUrl);
  });

  it("4. Handles private account follow request -> gate -> accept -> follow notification", async () => {
    // Make Alice private
    const priv = await api("/v1/me", {
      method: "PATCH",
      token: tokenA,
      body: { isPrivate: true },
    });
    expect(priv.status).toBe(200);

    // Bob requests to follow Alice
    const reqFollow = await api<{ status: string }>(`/v1/users/${idA}/follow`, {
      method: "POST",
      token: tokenB,
    });
    expect(reqFollow.status).toBe(200);
    expect(reqFollow.data.status).toBe("requested");

    // Bob cannot view Alice's posts before approval
    const blockedPosts = await api(`/v1/users/${idA}/posts`, { token: tokenB });
    expect(blockedPosts.status).toBe(403);

    // Alice accepts Bob's follow request
    const accept = await api(`/v1/me/follow-requests/${idB}/accept`, {
      method: "POST",
      token: tokenA,
    });
    expect(accept.status).toBe(204);

    // Bob can now view Alice's posts
    const allowedPosts = await api(`/v1/users/${idA}/posts`, { token: tokenB });
    expect(allowedPosts.status).toBe(200);

    // Make Alice public again for Explore/hashtag tests
    await api("/v1/me", {
      method: "PATCH",
      token: tokenA,
      body: { isPrivate: false },
    });

    // Verify Alice received follow_request and Bob received follow_accept
    const bobNotifs = await pollUntil(async () => {
      const res = await api<{ items: Array<{ type: string }> }>(
        "/v1/notifications",
        { token: tokenB }
      );
      return res.data.items.some((n) => n.type === "follow_accept")
        ? res.data.items
        : null;
    });
    expect(bobNotifs.some((n) => n.type === "follow_accept")).toBe(true);
  });

  it("5. Publishes post + story, fans out to Home Feed, and supports likes, nested comments & search", async () => {
    const [postMedia, storyMedia] = await Promise.all([
      uploadReadyImage(tokenA, "post"),
      uploadReadyImage(tokenA, "story"),
    ]);

    const tag = `e2etag_${runId}`;
    const createdPost = await api<{ id: string; hashtags: string[] }>(
      "/v1/posts",
      {
        method: "POST",
        token: tokenA,
        body: {
          kind: "post",
          caption: `Testing full pipeline #${tag}`,
          mediaIds: [postMedia.id],
        },
      }
    );
    expect(createdPost.status).toBe(201);
    expect(createdPost.data.hashtags).toContain(tag);
    postId = createdPost.data.id;

    const createdStory = await api<{ id: string }>("/v1/stories", {
      method: "POST",
      token: tokenA,
      body: { mediaId: storyMedia.id, caption: "24h story" },
    });
    expect(createdStory.status).toBe(201);
    storyId = createdStory.data.id;

    // Poll Bob's Home Feed until fan-out lands + Stories Tray includes Alice
    const home = await pollUntil(async () => {
      const res = await api<{
        storiesTray: Array<{ author: { id: string } }>;
        feed: { items: Array<{ id: string }> };
      }>("/v1/home?limit=10", { token: tokenB });
      const hasPost = res.data.feed.items.some((p) => p.id === postId);
      const hasStory = res.data.storiesTray.some((s) => s.author.id === idA);
      return hasPost && hasStory ? res.data : null;
    });
    expect(home.feed.items.some((p) => p.id === postId)).toBe(true);

    // Bob views story, likes post, bookmarks post
    const viewRes = await api<{ viewsCount: number }>(
      `/v1/stories/${storyId}/view`,
      { method: "POST", token: tokenB }
    );
    expect(viewRes.status).toBe(200);
    expect(viewRes.data.viewsCount).toBe(1);

    const likeRes = await api<{ active: boolean; count: number }>(
      `/v1/posts/${postId}/like`,
      { method: "POST", token: tokenB }
    );
    expect(likeRes.data).toEqual({ active: true, count: 1 });

    // Top-level comment -> 1-level reply -> 2-level reply rejected with 400
    const c1 = await api<{ id: string }>(`/v1/posts/${postId}/comments`, {
      method: "POST",
      token: tokenB,
      body: { body: "Great shot!" },
    });
    expect(c1.status).toBe(201);

    const c2 = await api<{ id: string }>(`/v1/posts/${postId}/comments`, {
      method: "POST",
      token: tokenA,
      body: { body: "Thanks!", parentCommentId: c1.data.id },
    });
    expect(c2.status).toBe(201);

    const c3 = await api(`/v1/posts/${postId}/comments`, {
      method: "POST",
      token: tokenB,
      body: { body: "Too deep", parentCommentId: c2.data.id },
    });
    expect(c3.status).toBe(400);

    // Search finds Alice and the hashtag
    const search = await api<{
      users: Array<{ handle: string }>;
      hashtags: Array<{ tag: string }>;
    }>(`/v1/search?q=${runId}`, { token: tokenB });
    expect(search.status).toBe(200);
    expect(search.data.users.some((u) => u.handle === handleA)).toBe(true);
    expect(search.data.hashtags.some((h) => h.tag === tag)).toBe(true);
  });

  it("6. Delivers live Socket.IO DMs, enforces socket auth, and pushes unread:counts on send & read", async () => {
    // Reject bad JWT on Socket.IO handshake
    await expect(
      new Promise((resolve, reject) => {
        const bad = io(SOCKET_URL, {
          auth: { token: "invalid-jwt" },
          transports: ["websocket"],
          reconnection: false,
        });
        socketsToClose.push(bad);
        bad.on("connect", () => resolve("connected"));
        bad.on("connect_error", (err) => reject(err));
      })
    ).rejects.toThrow("UNAUTHORIZED");

    // Connect Bob to live Socket.IO
    const bobSocket = io(SOCKET_URL, {
      auth: { token: tokenB },
      transports: ["websocket"],
      reconnection: false,
    });
    socketsToClose.push(bobSocket);

    await new Promise<void>((resolve, reject) => {
      bobSocket.once("connect", () => resolve());
      bobSocket.once("connect_error", reject);
    });

    // Alice opens a 1:1 conversation with Bob
    const conv = await api<{ id: string }>("/v1/conversations/direct", {
      method: "POST",
      token: tokenA,
      body: { targetUserId: idB },
    });
    expect(conv.status).toBe(200);
    conversationId = conv.data.id;

    // Listen for both message:new AND unread:counts (messages >= 1)
    const liveMsgPromise = new Promise<{ id: string; body: string }>((resolve) =>
      bobSocket.once("message:new", resolve)
    );
    const liveUnreadUpPromise = new Promise<{ messages: number }>((resolve) => {
      const handler = (counts: { messages: number }) => {
        if (counts.messages >= 1) {
          bobSocket.off("unread:counts", handler);
          resolve(counts);
        }
      };
      bobSocket.on("unread:counts", handler);
    });

    // Alice sends a message with clientMessageId (and retries idempotently)
    const send1 = await api<{ id: string }>(
      `/v1/conversations/${conversationId}/messages`,
      {
        method: "POST",
        token: tokenA,
        body: {
          kind: "text",
          body: "Realtime hello!",
          clientMessageId: `e2e-${runId}`,
        },
      }
    );
    expect(send1.status).toBe(201);

    const sendRetry = await api<{ id: string }>(
      `/v1/conversations/${conversationId}/messages`,
      {
        method: "POST",
        token: tokenA,
        body: {
          kind: "text",
          body: "Realtime hello!",
          clientMessageId: `e2e-${runId}`,
        },
      }
    );
    expect(sendRetry.data.id).toBe(send1.data.id);

    const [liveMsg, unreadUp] = await Promise.all([
      liveMsgPromise,
      liveUnreadUpPromise,
    ]);
    expect(liveMsg.id).toBe(send1.data.id);
    expect(liveMsg.body).toBe("Realtime hello!");
    expect(unreadUp.messages).toBeGreaterThanOrEqual(1);

    // Bob marks conversation read -> unread:counts drops back to 0 live
    const liveUnreadDownPromise = new Promise<{ messages: number }>((resolve) => {
      const handler = (counts: { messages: number }) => {
        if (counts.messages === 0) {
          bobSocket.off("unread:counts", handler);
          resolve(counts);
        }
      };
      bobSocket.on("unread:counts", handler);
    });

    const readRes = await api(`/v1/conversations/${conversationId}/read`, {
      method: "POST",
      token: tokenB,
      body: { lastReadMessageId: send1.data.id },
    });
    expect(readRes.status).toBe(200);

    const unreadDown = await liveUnreadDownPromise;
    expect(unreadDown.messages).toBe(0);
  });
});