import { WRITING_WINDOW_MS } from '@juben/contract'

/** 自己最近 30 秒内改过哪些内容块。到时间由自己移除，所以不用比对各台电脑的时钟。 */
export class WritingMarks {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly publish: (ids: string[]) => void

  constructor(publish: (ids: string[]) => void) {
    this.publish = publish
  }

  mark(id: string): void {
    const isNew = !this.timers.has(id)
    clearTimeout(this.timers.get(id))
    this.timers.set(
      id,
      setTimeout(() => this.remove(id), WRITING_WINDOW_MS),
    )
    if (isNew) this.publish([...this.timers.keys()])
  }

  private remove(id: string): void {
    this.timers.delete(id)
    this.publish([...this.timers.keys()])
  }

  clear(): void {
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
  }
}
