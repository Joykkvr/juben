import { MAX_SEGMENTS } from '@juben/contract'
import { formatSeconds } from '@juben/script'

/** 让 AI 写几格的几个选项。target 是每格多少秒。 */
export const SegmentOptions = ({ target }: { target: number }) =>
  Array.from({ length: MAX_SEGMENTS }, (_, i) => i + 1).map((count) => (
    <option key={count} value={count}>
      {count} 格 · 共 {formatSeconds(count * target)} 秒
    </option>
  ))
