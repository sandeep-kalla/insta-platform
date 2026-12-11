import type {
  CommentView,
  ConversationView,
  MessageView,
  NotificationView,
  PostView,
  RawComment,
  RawConversation,
  RawMessage,
  RawNotification,
  RawPost,
  RawStory,
  StoryView,
  UserSummary,
} from "@insta/contracts";
import { Errors } from "@insta/shared-errors";
import { identityClient } from "./identity-client.js";

export async function assertCanViewTarget(
  targetId: string,
  requestId: string,
  viewerId?: string
): Promise<void> {
  const access = await identityClient.canViewUser(
    targetId,
    { requestId },
    viewerId
  );
  if (access.allowed) return;
  if (access.reason === "private") {
    throw Errors.forbidden("This account is private");
  }
  throw Errors.notFound("Resource");
}

async function fetchUserMap(
  userIds: string[],
  requestId: string
): Promise<Map<string, UserSummary>> {
  const users = await identityClient.getUsersBatch(userIds, { requestId });
  return new Map(users.map((u) => [u.id, u]));
}

export async function hydratePosts(
  rawPosts: RawPost[],
  requestId: string
): Promise<PostView[]> {
  if (rawPosts.length === 0) return [];
  const userMap = await fetchUserMap(
    rawPosts.map((p) => p.authorId),
    requestId
  );

  return rawPosts.flatMap((post) => {
    const author = userMap.get(post.authorId);
    if (!author) return [];
    const { authorId: _ignored, ...rest } = post;
    return [{ ...rest, author }];
  });
}

export async function hydrateComments(
  rawComments: RawComment[],
  requestId: string
): Promise<CommentView[]> {
  if (rawComments.length === 0) return [];
  const userMap = await fetchUserMap(
    rawComments.map((c) => c.authorId),
    requestId
  );

  return rawComments.flatMap((comment) => {
    const author = userMap.get(comment.authorId);
    if (!author) return [];
    const { authorId: _ignored, ...rest } = comment;
    return [{ ...rest, author }];
  });
}

export async function hydrateStories(
  rawStories: RawStory[],
  requestId: string
): Promise<StoryView[]> {
  if (rawStories.length === 0) return [];
  const userMap = await fetchUserMap(
    rawStories.map((s) => s.authorId),
    requestId
  );

  return rawStories.flatMap((story) => {
    const author = userMap.get(story.authorId);
    if (!author) return [];
    const { authorId: _ignored, ...rest } = story;
    return [{ ...rest, author }];
  });
}

export async function hydrateStoryViewers(
  rawViewers: Array<{ viewerId: string; viewedAt: string }>,
  requestId: string
): Promise<Array<{ viewer: UserSummary; viewedAt: string }>> {
  if (rawViewers.length === 0) return [];
  const userMap = await fetchUserMap(
    rawViewers.map((v) => v.viewerId),
    requestId
  );

  return rawViewers.flatMap((item) => {
    const viewer = userMap.get(item.viewerId);
    if (!viewer) return [];
    return [{ viewer, viewedAt: item.viewedAt }];
  });
}

export async function hydrateConversations(
  rawConvs: RawConversation[],
  requestId: string
): Promise<ConversationView[]> {
  if (rawConvs.length === 0) return [];
  const allUserIds = rawConvs.flatMap((c) => c.participantIds);
  const userMap = await fetchUserMap(allUserIds, requestId);

  return rawConvs.map((conv) => {
    const { participantIds, ...rest } = conv;
    const participants = participantIds
      .map((id) => userMap.get(id))
      .filter((u): u is UserSummary => u !== undefined);
    return { ...rest, participants };
  });
}

export async function hydrateMessages(
  rawMessages: RawMessage[],
  requestId: string
): Promise<MessageView[]> {
  if (rawMessages.length === 0) return [];
  const userMap = await fetchUserMap(
    rawMessages.map((m) => m.senderId),
    requestId
  );

  return rawMessages.flatMap((msg) => {
    const sender = userMap.get(msg.senderId);
    if (!sender) return [];
    const { senderId: _ignored, ...rest } = msg;
    return [{ ...rest, sender }];
  });
}

export async function hydrateNotifications(
  rawNotifs: RawNotification[],
  requestId: string
): Promise<NotificationView[]> {
  if (rawNotifs.length === 0) return [];
  const userMap = await fetchUserMap(
    rawNotifs.map((n) => n.actorId),
    requestId
  );

  return rawNotifs.flatMap((n) => {
    const actor = userMap.get(n.actorId);
    if (!actor) return [];
    const { actorId: _ignored, ...rest } = n;
    return [{ ...rest, actor }];
  });
}