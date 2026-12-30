/** 一个主题的四个颜色，写的是深色界面里的样子。浅色界面里自动压暗，不用另外选。 */
export interface Accent {
  primary: string
  brand2: string
  brand3: string
  brand4: string
}
export interface AccentTheme extends Accent {
  id: string
  name: string
}

export const DEFAULT_ACCENT = 'lime'
/** 自带的几个，和 Atelier 一样。 */
export const PRESETS: readonly AccentTheme[] = [
  { id: 'lime', name: '青柠', primary: '#D4F53C', brand2: '#6FD6F0', brand3: '#F5D06A', brand4: '#A99FF5' },
  { id: 'violet', name: '电光紫', primary: '#A98BFF', brand2: '#7DD3FC', brand3: '#FCD34D', brand4: '#F9A8D4' },
  { id: 'orange', name: '信号橙', primary: '#FF6B2C', brand2: '#7DD3FC', brand3: '#FCD34D', brand4: '#C4B5FD' },
  { id: 'cyan', name: '冰川青', primary: '#3EE6D0', brand2: '#A78BFA', brand3: '#FCD34D', brand4: '#FDA4AF' },
  { id: 'pink', name: '珊瑚粉', primary: '#FF5C8A', brand2: '#C4B5FD', brand3: '#FCD34D', brand4: '#86EFAC' },
  { id: 'yellow', name: '柠檬黄', primary: '#FFD23F', brand2: '#93C5FD', brand3: '#FDBA74', brand4: '#F9A8D4' },
  { id: 'blue', name: '钴蓝', primary: '#6F8BFF', brand2: '#67E8F9', brand3: '#FDBA74', brand4: '#F9A8D4' },
]
export const presetOf = (id: string) => PRESETS.find((preset) => preset.id === id)

/** 全部能选的：自带的在前面，改过的用改过的，后面是自己加的。 */
export const themesOf = (saved: readonly AccentTheme[]): AccentTheme[] => [
  ...PRESETS.map((preset) => saved.find(({ id }) => id === preset.id) ?? preset),
  ...saved.filter(({ id }) => !presetOf(id)),
]

export const isHex = (text: string) => /^#[\da-f]{6}$/i.test(text)
export const isSame = (a: Accent, b: Accent) =>
  (['primary', 'brand2', 'brand3', 'brand4'] as const).every((key) => a[key].toLowerCase() === b[key].toLowerCase())

/** 名字前后的空格、大小写不算不一样。 */
const plain = (name: string) => name.trim().toLocaleLowerCase()
export const isTaken = (themes: readonly AccentTheme[], name: string, except?: string) =>
  themes.some((theme) => theme.id !== except && plain(theme.name) === plain(name))

/** 「新主题」「新主题 2」…… */
export function freeName(themes: readonly AccentTheme[], base: string): string {
  let name = base
  for (let i = 2; isTaken(themes, name); i += 1) name = `${base} ${i}`
  return name
}

type Triple = [number, number, number]

function toLinear(hex: string): Triple {
  const channel = (at: number) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return [channel(1), channel(3), channel(5)]
}
const luminance = ([r, g, b]: Triple) => 0.2126 * r + 0.7152 * g + 0.0722 * b
/** 两个亮度的对比度，1 到 21。 */
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

function toOklab(hex: string): Triple {
  const [r, g, b] = toLinear(hex)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
function luminanceOfOklab([L, a, b]: Triple): number {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const clamp = (value: number) => Math.max(0, Math.min(1, value))
  return luminance([
    clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ])
}

const LIGHT_CARD = luminance(toLinear('#FAFAFA'))
const DARK_CARD = luminance(toLinear('#18181B'))
const DARK_TEXT = luminance(toLinear('#0A0A0B'))
/** 比这更淡，就不容易看清了。 */
const ENOUGH = 3

/** 浅色界面里用的：颜色不变，只压暗到在浅色卡片上刚好看得清。压得更暗，青柠就成了橄榄绿。 */
export function lightOf(hex: string): string {
  const [own, a, b] = toOklab(hex)
  let L = Math.round(own * 100) / 100
  while (L > 0.2 && contrast(luminanceOfOklab([L, a, b]), LIGHT_CARD) < ENOUGH) L = Math.round(L * 100 - 1) / 100
  const chroma = Math.hypot(a, b).toFixed(4)
  const hue = ((Math.atan2(b, a) * 180) / Math.PI).toFixed(2)
  return `oklch(${L} ${chroma} ${hue})`
}

/** 深色界面里，放在这个颜色上的字用黑的还是白的。浅色界面里一律用白的。 */
export function textOn(hex: string): string {
  const own = luminance(toLinear(hex))
  return contrast(own, DARK_TEXT) >= contrast(own, 1) ? '#0A0A0B' : '#FFFFFF'
}

/** 深色界面里在卡片上看不清。浅色界面里自动压暗，不会看不清。 */
export const isFaint = (hex: string) => contrast(luminance(toLinear(hex)), DARK_CARD) < ENOUGH

/** 换掉整个页面的颜色。 */
export function applyAccent({ primary, brand2, brand3, brand4 }: Accent): void {
  const { style } = document.documentElement
  const both = (name: string, hex: string) => style.setProperty(name, `light-dark(${lightOf(hex)}, ${hex})`)
  both('--primary', primary)
  style.setProperty('--primary-foreground', `light-dark(#FFFFFF, ${textOn(primary)})`)
  both('--brand-2', brand2)
  both('--brand-3', brand3)
  both('--brand-4', brand4)
}
