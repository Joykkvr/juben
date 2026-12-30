import { api } from '@juben/contract'
import { mount } from '../http.ts'
import type { App } from '../http.ts'
import type { Services } from '../services.ts'

const ok = { ok: true } as const

export function aiRoutes(app: App, { ai, providers, writer }: Services): void {
  mount(app, api.ai, () => ai.choices())

  mount(app, api.aiSettings, () => ai.read())

  mount(app, api.updateAiSettings, async ({ body: { model, guide } }) => {
    if (model !== undefined) await ai.saveModel(model)
    if (guide !== undefined) await ai.saveGuide(guide)
    return ai.read()
  })

  mount(app, api.providers, () => providers.list())
  mount(app, api.addProvider, ({ body }) => providers.add(body))
  mount(app, api.updateProvider, ({ params, body }) => providers.update(params.id, body))
  mount(app, api.removeProvider, async ({ params }) => {
    await providers.remove(params.id)
    return ok
  })
  mount(app, api.restoreProvider, ({ params }) => providers.restore(params.id))
  mount(app, api.aiModels, async ({ body }) => ({ models: await providers.models(body) }))
  mount(app, api.testProvider, async ({ body }) => ({ ms: await providers.test(body) }))

  mount(app, api.modelRoutes, () => providers.routes())
  mount(app, api.updateModelRoute, async ({ body: { key, ...changes } }) => {
    await providers.arrange(key, changes)
    return providers.routes()
  })

  mount(app, api.writeStoryboard, async ({ params, body, session }) => ({
    id: await writer.start(session.user, params.id, { ...body, source: 'script' }),
  }))
}
