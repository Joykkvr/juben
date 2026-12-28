import { ySyncPluginKey } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { contentOf, createScriptDoc } from '../src/index.ts'
import { docJSON, field, segment, shot } from './build.ts'

/** 两格四镜的小剧本。 */
export const sample = () =>
  createScriptDoc(
    docJSON(
      segment('A', 'A'),
      shot({ id: 's1', seconds: 3 }, field('visual', '一')),
      shot({ id: 's2', seconds: 4, size: '中景' }, field('visual', '二')),
      shot({ id: 's3', seconds: 5 }, field('visual', '三')),
      segment('B', 'B'),
      shot({ id: 's4', seconds: 6 }, field('visual', '四')),
    ),
  )

export const newShot = (id: string) => {
  const element = new Y.XmlElement('shot')
  element.setAttribute('id', id)
  const visual = new Y.XmlElement('field')
  visual.setAttribute('kind', 'visual')
  visual.insert(0, [new Y.XmlText()])
  element.insert(0, [visual])
  return element
}

/** 两个人各开一份文档，默认实时同步；offline 里的改动等结束时再合并。 */
export function peers(source: Y.Doc) {
  const update = Y.encodeStateAsUpdate(source)
  const [a, b] = [new Y.Doc(), new Y.Doc()]
  for (const doc of [a, b]) Y.applyUpdate(doc, update, 'remote')
  let online = true
  const pipe = (from: Y.Doc, to: Y.Doc) =>
    from.on('update', (change: Uint8Array, origin: unknown) => {
      if (online && origin !== 'remote') Y.applyUpdate(to, change, 'remote')
    })
  pipe(a, b)
  pipe(b, a)
  const catchUp = (from: Y.Doc, to: Y.Doc) =>
    Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)), 'remote')
  return {
    a,
    b,
    offline(work: () => void) {
      online = false
      work()
      catchUp(a, b)
      catchUp(b, a)
      online = true
    },
  }
}

export const blocks = (doc: Y.Doc) => contentOf(doc).toArray() as Y.XmlElement[]
export const ids = (doc: Y.Doc) => blocks(doc).map((block) => block.getAttribute('id'))
export const byId = (doc: Y.Doc, id: string) => blocks(doc).find((block) => block.getAttribute('id') === id)!

/** 某一镜里第 n 段文字。 */
export function textAt(doc: Y.Doc, id: string, n = 0): Y.XmlText {
  const field = byId(doc, id).get(n) as Y.XmlElement
  if (field.length === 0) field.insert(0, [new Y.XmlText()])
  return field.get(0) as Y.XmlText
}

/** 模拟编辑器里的一次输入，来源标记和真实编辑器一样。 */
export function type(doc: Y.Doc, target: () => Y.XmlText, value: string, at?: number) {
  doc.transact(() => {
    const text = target()
    text.insert(at ?? text.length, value)
  }, ySyncPluginKey)
}

export const edit = (doc: Y.Doc, work: () => void) => doc.transact(work, ySyncPluginKey)
