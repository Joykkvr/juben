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
