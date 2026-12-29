import { api, STATUS_LABELS } from '@juben/contract'
import type { ScriptStatus } from '@juben/contract'
import { newId } from '@juben/script'
import type { PMNode } from '@juben/script'
import { ApiError } from '../errors.ts'
import { mount } from '../http.ts'
import type { App } from '../http.ts'
import type { Services } from '../services.ts'
import { versionRow } from '../versions/versions.ts'
import { liveScript, requireScript } from './routes.ts'

const ok = { ok: true } as const

const CHANGES = {
  submit: { name: '提交批准', from: 'draft', to: 'review' },
  withdraw: { name: '撤回', from: 'review', to: 'draft' },
  approve: { name: '批准', from: 'review', to: 'approved' },
  reopen: { name: '退回草稿', from: 'approved', to: 'draft' },
} as const satisfies Record<string, { name: string; from: ScriptStatus; to: ScriptStatus }>
type Action = keyof typeof CHANGES

function assertStatus(status: ScriptStatus, action: Action): void {
  const { name, from } = CHANGES[action]
  if (status !== from) throw new ApiError('conflict', `这份剧本现在是「${STATUS_LABELS[status]}」，不能${name}`)
}

/** 提交批准、撤回、批准、退回草稿。 */
export function reviewRoutes(app: App, { db, collab }: Services): void {
  /** 改状态、记一笔，批准时连版本一起，要么都写进去，要么都不写。 */
  const change = (scriptId: string, userId: string, action: Action, doc?: PMNode) =>
    db.$transaction(async (tx) => {
      const { from, to } = CHANGES[action]
      const where = { id: scriptId, ...liveScript }
      const { count } = await tx.script.updateMany({ where: { ...where, status: from }, data: { status: to } })
      if (count === 0) assertStatus((await requireScript(tx, scriptId)).status, action)
      const createdAt = new Date()
      const version = doc && versionRow({ scriptId, kind: 'approval', doc, userId, at: createdAt })
      if (version) await tx.version.create({ data: version })
      await tx.scriptEvent.create({
        data: { id: newId(), scriptId, action, userId, versionId: version?.id ?? null, createdAt },
      })
    })

  for (const [route, action] of [
    [api.submitScript, 'submit'],
    [api.withdrawScript, 'withdraw'],
  ] as const) {
    mount(app, route, async ({ params, session }) => {
      await change(params.id, session.user.id, action)
      await collab.refresh()
      return ok
    })
  }

  mount(app, api.approveScript, async ({ params, session }) => {
    const { id, status } = await requireScript(db, params.id)
    assertStatus(status, 'approve')
    const { id: userId } = session.user
    try {
      await collab.approve(id, userId, (doc) => change(id, userId, 'approve', doc))
    } catch (error) {
      if (error instanceof ApiError) throw error
      console.error(`[批准 ${id}]`, error)
      throw new ApiError('internal', '主机出错，批准没有成功，剧本还是待批准。请稍后再试')
    }
    return ok
  })

  mount(app, api.reopenScript, async ({ params, session }) => {
    const { id } = await requireScript(db, params.id)
    const { id: userId } = session.user
    await collab.reopen(id, userId, () => change(id, userId, 'reopen'))
    return ok
  })
}
