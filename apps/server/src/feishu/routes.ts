import { api } from '@juben/contract'
import { mount } from '../http.ts'
import type { App } from '../http.ts'
import { requireProject } from '../projects/routes.ts'
import type { Services } from '../services.ts'

export function feishuRoutes(app: App, { db, feishu, topics }: Services): void {
  mount(app, api.feishu, () => topics.state())

  mount(app, api.switchFeishu, async ({ body }) => {
    await feishu.turn(body.isOn)
    return topics.state()
  })

  mount(app, api.feishuSettings, () => feishu.read())

  mount(app, api.updateFeishuSettings, async ({ body }) => {
    const found = await feishu.connect(body)
    topics.forget()
    return { ...(await feishu.read()), found }
  })

  mount(app, api.topics, () => topics.list())

  mount(app, api.writeTopics, async ({ params, body: { topics: ids, ...how }, session }) => {
    await requireProject(db, params.id)
    return { ids: await topics.write(session.user, params.id, ids, how) }
  })
}
