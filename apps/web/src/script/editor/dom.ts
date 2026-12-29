/** 编辑器里的镜和格用普通网页元素画，不用 React：几百镜时更快，也不会打断输入法。 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { data?: Record<string, string> } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const { data, ...rest } = props
  const element = Object.assign(document.createElement(tag), rest)
  Object.assign(element.dataset, data)
  element.append(...children)
  return element
}

const GRIP = 'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01'
const MORE = 'M5 12h.01M12 12h.01M19 12h.01'
const PLUS = 'M12 5v14M5 12h14'
const IMAGE = 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4'
const COMMENT = 'M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-4 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z'
const ICONS = { grip: GRIP, more: MORE, plus: PLUS, image: IMAGE, comment: COMMENT }

/** 滚到中间并闪一下，好认出跳到了哪里。 */
export function point(element: HTMLElement): void {
  element.scrollIntoView({ block: 'center' })
  const ring = (color: string) => ({ boxShadow: `inset 0 0 0 2px ${color}` })
  element.animate([ring('var(--primary)'), ring('var(--primary)'), ring('transparent')], 1_600)
}

export function icon(name: keyof typeof ICONS): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', ICONS[name])
  svg.append(path)
  return svg
}
