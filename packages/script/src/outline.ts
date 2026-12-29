import type { Node as PMNode } from '@tiptap/pm/model'
import { FIELD_KINDS, toKind, toSize } from './kinds.ts'
import type { FieldKind, ShotSize } from './kinds.ts'
import { formatTotal, toTenths } from './seconds.ts'

export interface ShotContent {
  id: string
  seconds: number | null
  size: ShotSize | null
  /** 每类文字按出现顺序排列，空段落不算。 */
  texts: Record<FieldKind, string[]>
  images: string[]
}

export interface OutlineShot extends ShotContent {
  /** 镜号，每格从 1 开始，由位置算出来，不存进文档。 */
  no: number
  /** 在编辑器文档里的位置。 */
  pos: number
  segmentIndex: number
}

export type SegmentStatus = 'empty' | 'ok' | 'mismatch' | 'missing'

export interface OutlineSegment {
  /** 第一个格之前的镜归到「未分格」，它没有编号。 */
  id: string | null
  title: string
  pos: number
  targetTenths: number
  totalTenths: number
  /** 没填时长的镜数。 */
  missing: number
  status: SegmentStatus
  shots: OutlineShot[]
}

export interface Outline {
  segments: OutlineSegment[]
  /** 格数，不含「未分格」。 */
  segmentCount: number
  shotCount: number
  totalTenths: number
}

export const UNGROUPED_TITLE = '未分格'

// 编辑器里没改过的节点是同一个对象，所以打字时只需要重算正在改的那一镜。
const contentCache = new WeakMap<PMNode, ShotContent>()

export function readShot(node: PMNode): ShotContent {
  const cached = contentCache.get(node)
  if (cached) return cached
  const texts = Object.fromEntries(FIELD_KINDS.map((kind) => [kind, []])) as unknown as Record<FieldKind, string[]>
  const images: string[] = []
  node.forEach((child) => {
    if (child.type.name === 'shotImage') {
      const id = String(child.attrs.assetId ?? '')
      // 两个人同时换顺序时，同一张图可能出现两次，只算一次。
      if (id && !images.includes(id)) images.push(id)
    } else if (child.textContent.trim()) {
      texts[toKind(child.attrs.kind)].push(child.textContent)
    }
  })
  const seconds = Number(node.attrs.seconds)
  const content: ShotContent = {
    id: String(node.attrs.id ?? ''),
    seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : null,
    size: toSize(node.attrs.size),
    texts,
    images,
  }
  contentCache.set(node, content)
  return content
}

function statusOf(segment: OutlineSegment): SegmentStatus {
  if (segment.shots.length === 0) return 'empty'
  if (segment.missing > 0) return 'missing'
  return segment.totalTenths === segment.targetTenths ? 'ok' : 'mismatch'
}

/** 从文档算出格、镜号、合计。界面、导出、列表统计都用它，不要在别处另算。 */
export function buildOutline(doc: PMNode, defaultTarget: number): Outline {
  const segments: OutlineSegment[] = []
  const open = (id: string | null, title: string, pos: number, target: number) => {
    const segment: OutlineSegment = {
      id,
      title,
      pos,
      targetTenths: toTenths(target),
      totalTenths: 0,
      missing: 0,
      status: 'empty',
      shots: [],
    }
    segments.push(segment)
    return segment
  }

  doc.forEach((node, pos) => {
    if (node.type.name === 'segment') {
      open(
        String(node.attrs.id ?? ''),
        node.textContent,
        pos,
        (node.attrs.targetSeconds as number | null) ?? defaultTarget,
      )
    } else if (node.type.name === 'shot') {
      const segment = segments.at(-1) ?? open(null, UNGROUPED_TITLE, 0, defaultTarget)
      const content = readShot(node)
      segment.shots.push({
        ...content,
        no: segment.shots.length + 1,
        pos,
        segmentIndex: segments.length - 1,
      })
      if (content.seconds === null) segment.missing += 1
      else segment.totalTenths += toTenths(content.seconds)
    }
  })
  for (const segment of segments) segment.status = statusOf(segment)

  return {
    segments,
    segmentCount: segments.filter((segment) => segment.id !== null).length,
    shotCount: segments.reduce((sum, segment) => sum + segment.shots.length, 0),
    totalTenths: segments.reduce((sum, segment) => sum + segment.totalTenths, 0),
  }
}

/** 每一格、每一镜怎么称呼：「A · 室内」「A · 室内 · 第 3 镜」。按位置查。 */
export function namesOf({ segments }: Outline): Map<number, string> {
  const names = new Map<number, string>()
  for (const { id, title, pos, shots } of segments) {
    const name = title || '没有标题的格'
    if (id !== null) names.set(pos, name)
    for (const shot of shots) names.set(shot.pos, `${name} · 第 ${shot.no} 镜`)
  }
  return names
}

export interface Concern {
  /** 哪一格或哪一镜，点了跳过去。 */
  id: string
  name: string
  problem: string
}

/** 提交和批准之前提醒的地方：合计不对的格、没填时长的镜、画面为空的镜。 */
export function concernsOf(outline: Outline): Concern[] {
  const names = namesOf(outline)
  const concerns: Concern[] = []
  for (const { id, pos, status, totalTenths, targetTenths, shots } of outline.segments) {
    if (id !== null && status === 'mismatch') {
      const problem = `合计 ${formatTotal(totalTenths)} 秒，目标 ${formatTotal(targetTenths)} 秒`
      concerns.push({ id, name: names.get(pos)!, problem })
    }
    for (const shot of shots) {
      const problems = [shot.seconds === null && '没填时长', shot.texts.visual.length === 0 && '画面是空的']
      const problem = problems.filter(Boolean).join('，')
      if (problem) concerns.push({ id: shot.id, name: names.get(shot.pos)!, problem })
    }
  }
  return concerns
}
