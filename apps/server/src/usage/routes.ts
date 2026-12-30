import { api } from '@juben/contract'
import type { UsageQuery } from '@juben/contract'
import type { User } from '../db/generated/client.ts'
import { ApiError } from '../errors.ts'
import { mount } from '../http.ts'
import type { App } from '../http.ts'
import type { Services } from '../services.ts'

/** 编辑只看得到自己的。 */
function assertCanSee({ scope }: UsageQuery, { role }: User): void {
  if (scope === 'team' && role !== 'admin') throw new ApiError('forbidden', '只有管理员能看团队的用量')
}

export function usageRoutes(app: App, { usage }: Services): void {
  mount(app, api.usage, ({ body, session }) => {
    assertCanSee(body, session.user)
    return usage.summary(body, session.user)
  })
  mount(app, api.usageTasks, ({ body, session }) => {
    assertCanSee(body, session.user)
    return usage.tasks(body, session.user)
  })
}
