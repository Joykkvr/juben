import { HocuspocusProvider, MessageType } from '@hocuspocus/provider'
import { createDecoder, readVarString, readVarUint } from 'lib0/decoding'

function peek(event: MessageEvent) {
  const decoder = createDecoder(new Uint8Array(event.data as ArrayBuffer))
  readVarString(decoder)
  const type = readVarUint(decoder) as MessageType
  return {
    /** 正文和光标位置。心跳、保存状态、身份变化不算，任何时候都要马上处理。 */
    changesContent: type === MessageType.Sync || type === MessageType.Awareness,
    /** 主机没有收下这边的改动。协作库自己不通知，只是一直当作没送到。 */
    refused: type === MessageType.SyncStatus && readVarUint(decoder) === 0,
  }
}

/**
 * 拼音还没选成字时，先收着别人的改动，选完字再合并。
 * 不然两个人写到同一处时，输入法会被打断，把拼音留在正文里。
 */
export class PausableProvider extends HocuspocusProvider {
  private held: MessageEvent[] | null = null

  get isPaused(): boolean {
    return this.held !== null
  }

  pause(): void {
    this.held ??= []
  }

  resume(): void {
    const held = this.held ?? []
    this.held = null
    for (const event of held) super.onMessage(event)
  }

  override onMessage(event: MessageEvent): void {
    const { changesContent, refused } = peek(event)
    if (this.held && changesContent) this.held.push(event)
    else super.onMessage(event)
    if (refused) this.emit('refused')
  }

  /** 断线后收着的改动不要了：重新连上时，主机会把这边缺的都发过来。 */
  override onClose(): void {
    if (this.held) this.held = []
    super.onClose()
  }
}
