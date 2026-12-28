import { HocuspocusProvider, MessageType } from '@hocuspocus/provider'
import { createDecoder, readVarString, readVarUint } from 'lib0/decoding'

/** 正文和光标位置的消息。心跳、保存状态、身份变化不算，任何时候都要马上处理。 */
function changesContent(event: MessageEvent): boolean {
  const decoder = createDecoder(new Uint8Array(event.data as ArrayBuffer))
  readVarString(decoder)
  const type = readVarUint(decoder) as MessageType
  return type === MessageType.Sync || type === MessageType.Awareness
}

/**
 * 拼音还没选成字时，先收着别人的改动，选完字再合并。
 * 不然两个人写到同一处时，输入法会被打断，把拼音留在正文里。
 */
export class PausableProvider extends HocuspocusProvider {
  private held: MessageEvent[] | null = null

  pause(): void {
    this.held ??= []
  }

  resume(): void {
    const held = this.held ?? []
    this.held = null
    for (const event of held) super.onMessage(event)
  }

  override onMessage(event: MessageEvent): void {
    if (this.held && changesContent(event)) this.held.push(event)
    else super.onMessage(event)
  }

  /** 断线后编辑器会锁住，收着的改动不用再等。 */
  override onClose(): void {
    this.resume()
    super.onClose()
  }
}
