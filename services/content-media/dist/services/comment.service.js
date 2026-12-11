import { and, desc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { Errors } from "@insta/shared-errors";
import { db } from "../db/index.js";
import { comments, posts } from "../db/schema.js";
import { decodeCursor, encodeCursor } from "../lib/cursor.js";
import { publishContentEvent } from "../lib/events.js";
function toRawComment(row) {
    return {
        id: row.id,
        postId: row.postId,
        authorId: row.authorId,
        parentCommentId: row.parentCommentId,
        body: row.body,
        likesCount: row.likesCount,
        repliesCount: row.repliesCount,
        createdAt: row.createdAt.toISOString(),
    };
}
export async function createComment(authorId, postId, input) {
    const [post] = await db
        .select({
        id: posts.id,
        authorId: posts.authorId,
        commentsDisabled: posts.commentsDisabled,
    })
        .from(posts)
        .where(eq(posts.id, postId))
        .limit(1);
    if (!post)
        throw Errors.notFound("Post");
    if (post.commentsDisabled) {
        throw Errors.forbidden("Comments are disabled on this post");
    }
    let parentAuthorId = null;
    if (input.parentCommentId) {
        const [parent] = await db
            .select({
            id: comments.id,
            postId: comments.postId,
            authorId: comments.authorId,
            parentCommentId: comments.parentCommentId,
        })
            .from(comments)
            .where(eq(comments.id, input.parentCommentId))
            .limit(1);
        if (!parent || parent.postId !== postId) {
            throw Errors.notFound("Parent comment");
        }
        if (parent.parentCommentId !== null) {
            throw Errors.badRequest("Replies can only target top-level comments (1-level nesting)");
        }
        parentAuthorId = parent.authorId;
    }
    const created = await db.transaction(async (tx) => {
        const [comment] = await tx
            .insert(comments)
            .values({
            postId,
            authorId,
            parentCommentId: input.parentCommentId ?? null,
            body: input.body,
        })
            .returning();
        if (!comment)
            throw Errors.badRequest("Failed to create comment");
        await tx
            .update(posts)
            .set({ commentsCount: sql `${posts.commentsCount} + 1` })
            .where(eq(posts.id, postId));
        if (input.parentCommentId) {
            await tx
                .update(comments)
                .set({ repliesCount: sql `${comments.repliesCount} + 1` })
                .where(eq(comments.id, input.parentCommentId));
        }
        return comment;
    });
    await publishContentEvent("comment.created", {
        commentId: created.id,
        postId,
        postAuthorId: post.authorId,
        parentCommentId: created.parentCommentId,
        parentAuthorId,
        actorId: authorId,
    });
    return toRawComment(created);
}
export async function listComments(params) {
    const parsed = params.cursor ? decodeCursor(params.cursor) : null;
    const conditions = [
        eq(comments.postId, params.postId),
        params.parentCommentId
            ? eq(comments.parentCommentId, params.parentCommentId)
            : isNull(comments.parentCommentId),
    ];
    if (parsed) {
        conditions.push(or(lt(comments.createdAt, parsed.createdAt), and(eq(comments.createdAt, parsed.createdAt), lt(comments.id, parsed.id))));
    }
    const rows = await db
        .select()
        .from(comments)
        .where(and(...conditions))
        .orderBy(desc(comments.createdAt), desc(comments.id))
        .limit(params.limit + 1);
    const hasMore = rows.length > params.limit;
    const page = hasMore ? rows.slice(0, params.limit) : rows;
    const last = page[page.length - 1];
    return {
        items: page.map(toRawComment),
        pageInfo: {
            hasMore,
            nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
        },
    };
}
export async function deleteComment(actorId, commentId) {
    const [existing] = await db
        .select({
        id: comments.id,
        postId: comments.postId,
        authorId: comments.authorId,
        parentCommentId: comments.parentCommentId,
        postAuthorId: posts.authorId,
    })
        .from(comments)
        .innerJoin(posts, eq(posts.id, comments.postId))
        .where(eq(comments.id, commentId))
        .limit(1);
    if (!existing)
        throw Errors.notFound("Comment");
    if (existing.authorId !== actorId && existing.postAuthorId !== actorId) {
        throw Errors.forbidden("Only the comment author or post owner can delete this comment");
    }
    await db.transaction(async (tx) => {
        let removedCount = 1;
        if (existing.parentCommentId === null) {
            const deletedReplies = await tx
                .delete(comments)
                .where(eq(comments.parentCommentId, existing.id))
                .returning({ id: comments.id });
            removedCount += deletedReplies.length;
        }
        else {
            await tx
                .update(comments)
                .set({ repliesCount: sql `GREATEST(0, ${comments.repliesCount} - 1)` })
                .where(eq(comments.id, existing.parentCommentId));
        }
        await tx.delete(comments).where(eq(comments.id, existing.id));
        await tx
            .update(posts)
            .set({
            commentsCount: sql `GREATEST(0, ${posts.commentsCount} - ${removedCount})`,
        })
            .where(eq(posts.id, existing.postId));
    });
}
//# sourceMappingURL=comment.service.js.map