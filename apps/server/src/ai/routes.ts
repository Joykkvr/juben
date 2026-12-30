import { api } from '@juben/contract'
import { mount } from '../http.ts'
import type { App } from '../http.ts'
import type { Services } from '../services.ts'

export function aiRoutes(app: App, { ai, writer }: Services): void {
  mount(app, api.ai, async () => ({ isReady: (await ai.connection()) !== null }))

  mount(app, api.aiSettings, () => ai.read())

  mount(app, api.aiModels, async ({ body }) => ({ models: await ai.models(body) }))

  mount(app, api.updateAiSettings, async ({ body: { connection, guide } }) => {
    if (connection) await ai.connect(connection)
    if (guide !== undefined) await ai.saveGuide(guide)
    return ai.read()
  })

  mount(app, api.writeStoryboard, async ({ params, body, session }) => ({
    id: await writer.start(session.user, params.id, body),
  }))
}
