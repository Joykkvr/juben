import { api } from '@juben/contract'
import type { Post, WorkInput } from '@juben/contract'
import type { Db } from '../db/open.ts'
import { ApiError, notFound } from '../errors.ts'
import { mount } from '../http.ts'
import type { App } from '../http.ts'
import { liveScript } from '../scripts/routes.ts'
import type { Services } from '../services.ts'

const ok = { ok: true } as const

const toRow = ({ title, place, posts, note }: WorkInput) => ({ title, place, posts: JSON.stringify(posts), note })

/** 按哪天排：发布过的看最近一次发布，没有日期的看什么时候填的。 */
const dayOf = (posts: Post[], createdAt: Date): number =>
  Math.max(0, ...posts.map(({ date }) => Date.parse(date) || 0)) || createdAt.getTime()

/** 一份剧本只填一次，免得两个人各填一遍。 */
async function requireUnfilled(db: Pick<Db, 'work'>, script: { id: string; title: string }, isOne: boolean) {
  const filled = await db.work.findFirst({
    where: { scriptId: script.id, deletedAt: null },
    include: { createdBy: true },
  })
  if (!filled) return
  throw new ApiError(
    'conflict',
    `刚才${filled.createdBy.name}已经填过「${script.title}」了，所以${isOne ? '没有保存' : '这一次都没有加'}。清单里${
      filled.title === script.title ? '能看到填的是什么' : `叫「${filled.title}」`
    }`,
  )
}

export function workRoutes(app: App, { db }: Services): void {
  mount(app, api.works, async () => {
    // 两样要同一刻读出来，不然刚好有人在填时，一部会出现两次。
    const [scripts, works] = await db.$transaction([
      db.script.findMany({
        where: { ...liveScript, status: 'approved', works: { none: { deletedAt: null } } },
        include: { project: true, events: { where: { action: 'approve' }, orderBy: { createdAt: 'desc' }, take: 1 } },
      }),
      db.work.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        include: { updatedBy: true, script: { include: { project: true } } },
      }),
    ])
    return {
      waiting: scripts
        .map(({ id, title, project, events, updatedAt }) => ({
          scriptId: id,
          title,
          project: project.name,
          approvedAt: (events[0]?.createdAt ?? updatedAt).toISOString(),
        }))
        .sort((a, b) => b.approvedAt.localeCompare(a.approvedAt)),
      works: works
        .map((work) => ({ ...work, posts: JSON.parse(work.posts) as Post[] }))
        .sort((a, b) => dayOf(b.posts, b.createdAt) - dayOf(a.posts, a.createdAt))
        .map(({ id, title, place, posts, note, script, updatedAt, updatedBy }) => ({
          id,
          title,
          place,
          posts,
          note,
          script:
            script && !script.deletedAt && !script.project.deletedAt
              ? { id: script.id, project: script.project.name }
              : null,
          updatedAt: updatedAt.toISOString(),
          updatedBy: updatedBy.name,
        })),
    }
  })

  mount(app, api.addWorks, async ({ body: { works }, session }) => {
    const now = Date.now()
    const { id: userId } = session.user
    await db.$transaction(async (tx) => {
      for (const [index, { id, scriptId, ...input }] of works.entries()) {
        const data = { ...toRow(input), updatedById: userId, updatedAt: new Date(now), editId: id }
        // 上次其实加好了，页面没等到回应，拿同一个编号又发了一次：换成后来的内容，不多加一部。
        const kept = await tx.work.findUnique({ where: { id }, include: { deletedBy: true } })
        if (kept?.deletedBy) {
          const { title, deletedBy } = kept
          throw new ApiError('conflict', `「${title}」刚才已经加好了，后来被${deletedBy.name}删掉了。在回收站里能恢复`)
        }
        if (kept) {
          // 这期间有人接着改过的不动，不然会盖掉。
          if (kept.editId === id) await tx.work.update({ where: { id }, data })
          continue
        }
        // 正在填的时候，剧本可能被彻底删掉了，片子照样记下来。
        const script = scriptId ? await tx.script.findUnique({ where: { id: scriptId } }) : null
        if (script) await requireUnfilled(tx, script, works.length === 1)
        await tx.work.create({
          // 清单里新的在前。前面的算晚一毫秒，一次加的几部才和原来的顺序一样。
          data: { ...data, id, scriptId: script?.id, createdById: userId, createdAt: new Date(now - index) },
        })
      }
    })
    return ok
  })

  mount(app, api.updateWork, async ({ params: { id }, body: { updatedAt, editId, ...input }, session }) => {
    const { count } = await db.work.updateMany({
      // 同一个窗口接着存的不拦：可能只是没等到回应，又点了一次保存。
      where: { id, deletedAt: null, OR: [{ updatedAt: new Date(updatedAt) }, { editId }] },
      data: { ...toRow(input), updatedById: session.user.id, updatedAt: new Date(), editId },
    })
    if (count > 0) return ok
    const work = await db.work.findUnique({ where: { id }, include: { updatedBy: true, deletedBy: true } })
    if (!work) throw notFound('成品')
    const { updatedBy, deletedBy } = work
    throw new ApiError(
      'conflict',
      deletedBy
        ? `刚才${deletedBy.name}把这一条删掉了，所以没有保存。先从回收站里恢复，才能改`
        : `刚才${updatedBy.name}改过这一条，所以没有保存。看一眼现在的，再保存一次`,
    )
  })

  mount(app, api.trashWork, async ({ params, session }) => {
    const { count } = await db.work.updateMany({
      where: { id: params.id, deletedAt: null },
      data: { deletedAt: new Date(), deletedById: session.user.id },
    })
    if (count === 0) throw notFound('成品')
    return ok
  })
}
