import { api, canDeleteComment, canResolveComment } from '@juben/contract'
import type { Comment as CommentView } from '@juben/contract'
import { newId } from '@juben/script'
import type { Comment, User } from '../db/generated/client.ts'
import { ApiError, notFound } from '../errors.ts'
import { mount } from '../http.ts'
import type { App } from '../http.ts'
import { liveScript, requireScript } from '../scripts/routes.ts'
import type { Services } from '../services.ts'

const ok = { ok: true } as const

const toView = ({ id, author, body, createdAt, deletedAt }: Comment & { author: User }): CommentView => ({
  id,
  author: { id: author.id, name: author.name, color: author.color },
  body: deletedAt ? null : body,
  createdAt: createdAt.toISOString(),
})

const notDeleted = { deletedAt: null }
/** 开头那条删掉后，下面还有回复就留着位置，没有了就整条不显示。 */
const shownThread = { parentId: null, OR: [notDeleted, { replies: { some: notDeleted } }] }

export function commentRoutes(app: App, { db, collab }: Services): void {
  const inOrder = { orderBy: { createdAt: 'asc' } } as const
  const changed = (scriptId: string) => {
    collab.announce(scriptId, { t: 'comments' })
    return ok
  }

  async function requireThread(id: string) {
    const thread = await db.comment.findFirst({ where: { id, ...shownThread, script: liveScript } })
    if (!thread) throw notFound('评论')
    return thread
  }
  async function requireComment(id: string) {
    const comment = await db.comment.findFirst({ where: { id, ...notDeleted, script: liveScript } })
    if (!comment) throw notFound('评论')
    return comment
  }

  mount(app, api.comments, async ({ params }) => {
    await requireScript(db, params.id)
    const threads = await db.comment.findMany({
      where: { scriptId: params.id, ...shownThread },
      include: {
        author: true,
        resolvedBy: true,
        replies: { where: notDeleted, include: { author: true }, ...inOrder },
      },
      ...inOrder,
    })
    return threads.map((thread) => ({
      ...toView(thread),
      blockId: thread.blockId!,
      quote: thread.quote!,
      resolved: thread.resolvedAt && { by: thread.resolvedBy!.name, at: thread.resolvedAt.toISOString() },
      replies: thread.replies.map(toView),
    }))
  })

  mount(app, api.createComment, async ({ params, body, session }) => {
    const script = await requireScript(db, params.id)
    await db.comment.create({
      data: { id: newId(), scriptId: script.id, ...body, authorId: session.user.id, createdAt: new Date() },
    })
    return changed(script.id)
  })

  mount(app, api.replyComment, async ({ params, body, session }) => {
    const { id: parentId, scriptId, resolvedAt } = await requireThread(params.id)
    if (resolvedAt) throw new ApiError('conflict', '这条评论已经标记为已解决，先重新打开才能回复')
    await db.comment.create({
      data: { id: newId(), scriptId, parentId, body: body.body, authorId: session.user.id, createdAt: new Date() },
    })
    return changed(scriptId)
  })

  mount(app, api.editComment, async ({ params, body, session }) => {
    const comment = await requireComment(params.id)
    if (comment.authorId !== session.user.id) throw new ApiError('forbidden', '只能改自己的评论')
    await db.comment.update({ where: { id: comment.id }, data: { body: body.body } })
    return changed(comment.scriptId)
  })

  mount(app, api.resolveComment, async ({ params, body, session }) => {
    const thread = await requireThread(params.id)
    if (!canResolveComment(session.user, thread.authorId)) {
      throw new ApiError('forbidden', '只有管理员、编辑和写这条评论的人能标记已解决')
    }
    // 两个人同时点时，记先点的那个人。
    await db.comment.updateMany({
      where: { id: thread.id, resolvedAt: body.resolved ? null : { not: null } },
      data: body.resolved
        ? { resolvedAt: new Date(), resolvedById: session.user.id }
        : { resolvedAt: null, resolvedById: null },
    })
    return changed(thread.scriptId)
  })

  mount(app, api.deleteComment, async ({ params, session }) => {
    const comment = await requireComment(params.id)
    if (!canDeleteComment(session.user, comment.authorId)) throw new ApiError('forbidden', '只能删自己的评论')
    await db.comment.update({ where: { id: comment.id }, data: { deletedAt: new Date() } })
    return changed(comment.scriptId)
  })
}
