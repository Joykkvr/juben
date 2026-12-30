import { findLinks, platformOf, PLATFORMS, WEB_LINK } from '@juben/contract'
import type { Post } from '@juben/contract'
import { isoDay } from './format.ts'

/** 同一个平台的别的叫法，换成清单里用的名字。 */
export const usual = (text: string): string => text.replace(/哔哩哔哩|bilibili|b站/gi, 'B站')
const isUsual = (name: string): boolean => PLATFORMS.some((one) => usual(name).includes(one))

export const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, ' ')

/** 空着的几种写法：画一条横线、写个「无」、公式没有查到。 */
export const isBlank = (text: string): boolean =>
  /^([-—–/\\×✗✘]+|#?N\/?A|#[A-Z\d/]+[!?]|暂?(无|没有)(链接|网址|平台|日期)?|未知)$/i.test(text)

const DOING = '发布?|上线|上传|投放|排期?|定|完成|做完?|出片?|剪辑?|制作|拍摄?|审核?|通过|开始'
/** 还没有发的几种写法，后面可能还有别的话。 */
const NOT_YET = new RegExp(
  `^(否|(还|尚|暂时?|目前)?([未没待不]有?|等待?)(${DOING})|暂[停缓定]|(准备|计划|打算|即将|预计)(${DOING})?|(审核|剪辑|制作|拍摄|处理|修改|排期|上传|渲染|进行|筹备)中)`,
)
const hasWords = (text: string): boolean => /[\p{L}\p{N}]/u.test(text)
/** 只写着还没有：「待定」「剪辑中」。 */
export const isNotReady = (text: string): boolean => NOT_YET.test(text) && !hasWords(text.replace(NOT_YET, ''))
/** 钟点、星期、「已发」，不用另外记。 */
const PLAIN = /\d{1,2}:\d\d(:\d\d)?|[上下]午|(星期|周)[一二三四五六日天]|已?(发布?|上线|完成)了?|链接|是|有/g

/** 一格里写了什么。 */
interface Said {
  label: string
  /** 去掉网址以后的整句话。 */
  words: string
  links: string[]
  dates: string[]
  /** 写着还没发。 */
  isNotYet: boolean
  /** 都认得出，没有别的话。 */
  isClear: boolean
}

/** 抖音、小红书里「复制链接」得到的一整段话，除了网址都没有用。 */
const isShared = (text: string): boolean => /复制|打开|【/.test(text) && findLinks(text).length > 0
/** 去掉开头的括号、冒号。 */
const inside = (text: string): string => text.replace(/^[^\p{L}\p{N}]+/u, '')

function hear(label: string, text: string, today: Date): Said {
  const links = findLinks(text)
  const bare = links.reduce((left, link) => left.replace(link, ' '), text)
  const words = isShared(text) ? '' : bare.replace(/\s+/g, ' ').trim()
  // 一格里可以写几个日期，除了日期没有别的话才算。
  const each = inside(words)
    .split(/[\s、,，;；&+]+/)
    .map((piece) => readDate(piece, today))
  const isList = each.every(([date, after]) => date && !after)
  const [first, after] = readDate(inside(words), today)
  const left = isList ? '' : inside(after)
  const more = links.reduce((rest, link) => rest.replaceAll(platformOf(link), ''), usual(left.replace(NOT_YET, '')))
  return {
    label,
    words,
    links,
    dates: isList ? each.map(([date]) => date) : first ? [first] : [],
    isNotYet: NOT_YET.test(left),
    isClear: !hasWords(more.replace(PLAIN, '')),
  }
}

/** 写进备注里是哪一句。 */
const line = ({ label, words }: Said): string => (words.startsWith(label) ? words : `${label}：${words}`)

const PIECE = new RegExp(`(?:${WEB_LINK.source}|[（(][^（()）]*[）)]|(?<=\\d)/(?=\\d)|[^、,，/;；|｜+&\\n])+`, 'gi')
/** 平台那一格里，一个一个分开。都是常见的平台时，空格也算分开；别的空格可能就是名字里的。 */
const piecesOf = (text: string): string[] =>
  (isShared(text) ? [text] : (text.match(PIECE) ?? [])).flatMap((piece) => {
    const names = piece.trim().split(/\s+/)
    return names.every((name) => PLATFORMS.includes(usual(name))) ? names : piece.trim() || []
  })
/** 「抖音：https://…」「小红书 12/30」，后面写的是这个平台自己的。 */
const OWN = new RegExp(
  `^((?:(?!https?:)[^:：])+(?=[:：])|${PLATFORMS.join('|')}|哔哩哔哩|bilibili)\\s*[:：]?\\s*(.+)$`,
  'is',
)

interface Cells {
  platform: string
  url: string
  date: string
  state: string
  /** 一个平台一列的：哪个平台，那一格里写了什么。 */
  own: [platform: string, text: string][]
}

/**
 * 一行里发到了哪。几样写在一起的分开，网址、日期一个对一个；没写平台的先空着，存的时候按网址认。
 * 用不上的话都在 notes 里，不悄悄丢掉。
 */
export function postsOf({ platform, url, date, state, own }: Cells, today: Date): { posts: Post[]; notes: string[] } {
  const common = [hear('链接', url, today), hear('日期', date, today), hear('状态', state, today)]
  const told = new Map<string, Said[]>()
  const tell = (name: string, ...said: Said[]) => told.set(name, [...(told.get(name) ?? []), ...said])

  for (const piece of piecesOf(platform)) {
    const [, name = '', after = ''] = (!isShared(piece) && OWN.exec(piece)) || []
    const its = hear(name.trim(), after, today)
    const all = hear('平台', piece, today)
    const isOwn = its.links.length > 0 || its.dates.length > 0 || its.isNotYet || its.isClear
    // 后面又有一个平台的话，分不清说的是哪一个。
    if (after && isOwn && !isUsual(its.words)) tell(its.label, its)
    else if (all.links.length > 0 || all.isNotYet) {
      for (const known of PLATFORMS) if (usual(piece).includes(known)) tell(known)
      common.push(all)
    } else tell(piece)
  }
  for (const [name, text] of own) if (text) tell(name, hear(name, text, today))

  const links = common.flatMap((said) => said.links)
  const posts = [...told].map(([name, said]) => {
    const [its = '', ...more] = said.flatMap((one) => one.links)
    links.push(...more)
    return { platform: name, url: its, date: said.flatMap((one) => one.dates)[0] ?? '', said }
  })
  // 先看网址是哪家的。剩下的个数一样，就按顺序一个对一个；明明是两家的不硬凑。
  for (const post of posts) {
    const at = post.url ? -1 : links.findIndex((link) => usual(post.platform).includes(platformOf(link)))
    if (at >= 0) post.url = links.splice(at, 1)[0]!
  }
  const open = posts.filter((post) => !post.url)
  if (
    open.length === links.length &&
    !open.some((post, at) => isUsual(post.platform) && isUsual(platformOf(links[at]!)))
  ) {
    for (const post of open) post.url = links.shift()!
  }
  posts.push(...links.map((link) => ({ platform: '', url: link, date: '', said: [] })))

  const dates = common.flatMap((said) => said.dates)
  const isEach = dates.length === posts.length
  for (const [at, post] of posts.entries()) post.date ||= dates[isEach ? at : 0] ?? ''

  // 有链接的一定发了。日子还没到的，就是还没发。
  const isOut = (post: (typeof posts)[number]) =>
    post.url !== '' || !([...common, ...post.said].some((said) => said.isNotYet) || post.date > isoDay(today))
  const out = posts.filter(isOut)
  const waiting = posts.filter((post) => !isOut(post)).map((post) => post.platform)
  const isDated = out.length > 0 && (isEach || dates.length === 1)
  return {
    posts: out.map((post) => ({ platform: post.platform, url: post.url, date: post.date })),
    notes: [
      ...(waiting.length > 0 ? [`还没发到${waiting.join('、')}`] : []),
      ...common.filter((said) => !said.isClear || (said.dates.length > 0 && !isDated)).map(line),
      ...posts.flatMap((post) =>
        post.said.filter((said) => !said.isClear || (said.dates.length > 0 && !out.includes(post))).map(line),
      ),
    ],
  }
}

const DATES = [
  /^(\d{4})(\d\d)(\d\d)(?!\d)/,
  // 「1.2w」是播放量。
  /^(?:(\d{4}|\d\d)\s*[-/.年]\s*)?(\d{1,2})\s*[-/.月]\s*(\d{1,2})[日号]?(?![-/.\d]|\s*[wk万亿])/i,
]

/** 开头的日期写成「2026-12-30」，和后面剩下的字。认不出就是空的。没写年份的，算最近过去的那一天。 */
function readDate(text: string, today: Date): [date: string, after: string] {
  const found = DATES.map((date) => date.exec(text)).find(Boolean)
  const [typed = '', year = '', month, day] = found ?? []
  const inYear = (one: number) => new Date(one, Number(month) - 1, Number(day))
  const thisYear = today.getFullYear()
  const at = inYear(
    year ? Number(year) + (year.length === 2 ? 2000 : 0) : inYear(thisYear) > today ? thisYear - 1 : thisYear,
  )
  // 2 月 30 日会自己变成 3 月 2 日。
  return found && at.getMonth() + 1 === Number(month) ? [isoDay(at), text.slice(typed.length)] : ['', text]
}
