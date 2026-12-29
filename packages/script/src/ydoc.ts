import type { JSONContent } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { newId } from './ids.ts'
import { scriptSchema } from './nodes.ts'

/** 正文在协作文档里的名字，页面的协作扩展也要用这个名字。 */
export const CONTENT_FIELD = 'content'

/** 剧本结构有不兼容的变化时加 1。格式号低的旧页面只能读，不能写。 */
export const FORMAT_VERSION = 1

export const contentOf = (ydoc: Y.Doc): Y.XmlFragment => ydoc.getXmlFragment(CONTENT_FIELD)

/** 写入初始内容。只能由主机调用一次；页面也写的话，重连时内容会重复。 */
export function createScriptDoc(json: JSONContent): Y.Doc {
  const ydoc = new Y.Doc()
  ydoc.transact(() => {
    prosemirrorJSONToYXmlFragment(scriptSchema, json, contentOf(ydoc))
    repairScriptDoc(ydoc)
  })
  return ydoc
}

export function readScriptDoc(ydoc: Y.Doc): PMNode {
  return yXmlFragmentToProseMirrorRootNode(contentOf(ydoc), scriptSchema)
}

/** 有永久编号的内容块。 */
export const WITH_ID: ReadonlySet<string> = new Set(['segment', 'shot', 'paragraph', 'heading'])

function* elementsIn(parent: Y.XmlFragment): Generator<Y.XmlElement> {
  for (const child of parent.toArray()) {
    if (!(child instanceof Y.XmlElement)) continue
    yield child
    yield* elementsIn(child)
  }
}

/** 给这些内容块和它们里面的段落都换新编号，复制时用。 */
export function renewIds(elements: Y.XmlElement[]): void {
  for (const element of elements) {
    if (WITH_ID.has(element.nodeName)) element.setAttribute('id', newId())
    for (const inner of elementsIn(element)) if (WITH_ID.has(inner.nodeName)) inner.setAttribute('id', newId())
  }
}

/** 最外层只能是内容块。页面不会往那里写纯文字，真有人塞进去了就删掉，不然整份都读不出来，也存不了。 */
function removeLooseText(ydoc: Y.Doc): void {
  const content = contentOf(ydoc)
  const loose = content.toArray().flatMap((child, i) => (child instanceof Y.XmlElement ? [] : [i]))
  if (loose.length > 0) ydoc.transact(() => loose.reverse().forEach((i) => content.delete(i, 1)))
}

/** 补上缺少的编号，重复的给后出现的那个换新编号，返回改了几处。主机每次保存前调用。 */
export function repairScriptDoc(ydoc: Y.Doc): number {
  removeLooseText(ydoc)
  const seen = new Set<string>()
  const broken: Y.XmlElement[] = []
  for (const element of elementsIn(contentOf(ydoc))) {
    if (!WITH_ID.has(element.nodeName)) continue
    const id = element.getAttribute('id')
    if (id && !seen.has(id)) seen.add(id)
    else broken.push(element)
  }
  if (broken.length > 0) {
    ydoc.transact(() => {
      for (const element of broken) element.setAttribute('id', newId())
    })
  }
  return broken.length
}
