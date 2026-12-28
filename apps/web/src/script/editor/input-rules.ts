import { FIELD_KINDS, KIND_LABELS, matchShotMarker } from '@juben/script'
import { InputRule } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { createShot, shotAround } from './commands.ts'
import type { Layout } from './commands.ts'

const MARKER = /^\s*\d+\s*[（(][^（()）]*[）)]$/
const LABEL = new RegExp(`^(${FIELD_KINDS.map((kind) => KIND_LABELS[kind]).join('|')})[：:]$`)

/** 输入「1（2.5s）」新建一镜，时长填 2.5。数字只是写法，镜号由系统算。 */
export const shotMarkerRule = () =>
  new InputRule({
    find: MARKER,
    handler: ({ state, range, match }) => {
      const marker = matchShotMarker(match[0].trim())
      const { tr, schema } = state
      const $from = tr.doc.resolve(range.from)
      const shot = shotAround($from)
      const isPlain = $from.depth === 1 && $from.parent.type.name === 'paragraph'
      if (!marker || (!shot && !isPlain)) return null

      const block = $from.parent
      const rest = block.cut(range.to - $from.start())
      const visual = schema.nodes.field!.create(
        { kind: 'visual' },
        rest.textContent ? schema.text(rest.textContent) : null,
      )
      const created = createShot(schema, { seconds: marker.seconds, size: marker.size ?? null }, [visual])
      let at: number
      if (shot) {
        // 在镜里输入：标记所在的这一行搬到新的一镜，原来那一镜不留空行。
        at = $from.after(1)
        const alone = shot.children.filter((child) => child.attrs.kind === block.attrs.kind).length === 1
        if (alone) tr.delete(range.from, $from.end())
        else tr.delete($from.before(), $from.after())
        at = tr.mapping.map(at)
        tr.insert(at, created)
      } else {
        at = $from.before()
        tr.replaceWith(at, $from.after(), created)
      }
      tr.setSelection(TextSelection.create(tr.doc, at + 2)).scrollIntoView()
      return undefined
    },
  })

/** 剧本视图里在镜里另起一行，以「镜头：」这类开头，这一行变成对应的类型。 */
export const kindLabelRule = (layout: () => Layout) =>
  new InputRule({
    find: LABEL,
    handler: ({ state, range, match }) => {
      const $from = state.tr.doc.resolve(range.from)
      if (layout() !== 'script' || $from.parent.type.name !== 'field') return null
      const kind = FIELD_KINDS.find((name) => KIND_LABELS[name] === match[1])!
      state.tr.delete(range.from, range.to).setNodeAttribute($from.before(), 'kind', kind)
      return undefined
    },
  })
