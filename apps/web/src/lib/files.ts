/**
 * 复制文字。页面从内网 HTTP 打开时，浏览器禁用新的剪贴板接口，所以借一个看不见的输入框来复制。
 * 弹窗会把焦点锁在自己里面，所以输入框要放进弹窗。
 */
export function copyText(text: string): boolean {
  const parent = document.activeElement?.closest('[role=dialog]') ?? document.body
  const area = document.createElement('textarea')
  area.value = text
  area.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
  parent.append(area)
  area.select()
  const copied = document.execCommand('copy')
  area.remove()
  return copied
}

export function download(name: string, data: Blob): void {
  const url = URL.createObjectURL(data)
  // 文件名里不能有这些符号。
  Object.assign(document.createElement('a'), { href: url, download: name.replace(/[\\/:*?"<>|]/g, ' ') }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** 读文字文件。Windows 记事本存的旧文件可能是 GBK 编码，按 UTF-8 读不通时改用它。 */
export async function readText(file: File): Promise<string> {
  const bytes = await file.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('gb18030').decode(bytes)
  }
}
