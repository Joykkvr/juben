import { PLATFORMS } from '@juben/contract'
import type { WorkInput } from '@juben/contract'
import { isBlank, isNotReady, oneLine, postsOf, usual } from './said.ts'

/** 没有表头时，按这个顺序认。 */
const COLUMNS = ['title', 'place', 'platform', 'url', 'date', 'note']

/**
 * 表头怎么认。从上往下挑，每种只要最像的那一列：又有「选题」又有「标题」时，「标题」才是片名。
 * 只认写在这里的。「参考链接」「完成日期」这样的要是猜错了，会悄悄记错；认不出来，反而看得到。
 */
const HEADERS: [string, RegExp][] = [
  ['title', /^([片剧]名|题目|(视频|作品|影片|短片|短视频|成片|成品)?(标题|名称?|名字))$/],
  ['title', /^(视频|作品|影片|短片|短视频|片子|剧本|选题|内容|主题|(剧本|选题|文件|项目)名称?)$/],
  // 「网盘链接」说的是成片在哪，不是发出去的那一条。
  ['place', /^(成片|成品|存放|存储|保存)(在哪里?|(下载)?(位置|地址|链接|路径|文件夹?))?$/],
  [
    'place',
    /^(文件|视频文件|下载|飞书|NAS)(位置|地址|链接|路径|夹)?$|[云网硬U]盘(位置|地址|链接)?$|^(在哪里?|位置|路径)$/i,
  ],
  ['url', /^(发布|作品|平台)(链接|网址|地址|url)$/i],
  ['url', /^(视频|分享|观看|播放)?(链接|网址|url)(地址)?$/i],
  ['platform', /^(发布|投放|上线)?(平台|渠道)(名称?)?$|^发(布[在到]|在|到了?)哪里?$/],
  ['date', /^(发布|发片|上线|首发|上传)日期?$|^哪天发的?$/],
  ['date', /^(发布|发片|上线|首发|上传)时间$/],
  ['date', /^(日期|时间)$/],
  ['state', /^(发布|制作|当前)?(状态|进度)$|^是否(已?发布?|上线)$/],
  ['note', /^(备注|说明)(说明|信息)?$/],
]
/** 一个平台一列的。 */
const OWN = new RegExp(`^(${PLATFORMS.join('|')})(发布)?(链接|网址|地址|日期|时间)?$`)

export interface Film extends WorkInput {
  /** 由几行合成的。 */
  rows: number
}

export interface Sheet {
  films: Film[]
  /** 有表头时，表头上面的几行，和有字但是没有用到的几列。 */
  unused: string[]
}

/** 把从 Excel 里复制的文字认成一部部片子。认不出来的放进备注，不悄悄丢掉。 */
export function readSheet(text: string, today = new Date()): Sheet {
  const rows = rowsOf(text)
  // 表头上面常常还有大标题、说明。
  const top = rows.slice(0, 5).findIndex((row) => isHeader(row))
  // 没有表头，左边又空着一列，或者是序号的，从后面那一列认起。
  while (top < 0 && rows.length > 0 && rows.every((row) => row.length > 0 && /^\d{0,3}$/.test(row[0]!))) {
    for (const row of rows) row.shift()
  }

  const films: Film[] = []
  const unused = new Set(top > 0 ? [`表头上面的 ${top} 行`] : [])
  let names: string[] | null = null
  let columns: (string | null)[] = COLUMNS
  let isUnderHeader = false
  for (const row of rows.slice(Math.max(top, 0))) {
    // 表头后面还可能有：接着又贴了一张，或者为了打印，隔一段重复一次。
    if (isHeader(row, isUnderHeader)) {
      // 分两层的，下面那层写得更细。
      names = row.map((name, at) => name || (isUnderHeader && names?.[at]) || '')
      columns = columnsOf(names)
      isUnderHeader = true
      continue
    }
    isUnderHeader = false

    const cells = row.map((cell, at) => (columns[at] !== 'title' && isBlank(cell) ? '' : cell))
    const cell = (column: string) => cells[columns.indexOf(column)] ?? ''
    const title = oneLine(cell('title'))
    const place = isNotReady(cell('place')) ? '' : oneLine(cell('place'))
    const { posts, notes } = postsOf(
      {
        platform: cell('platform'),
        url: cell('url'),
        date: cell('date'),
        state: cell('state'),
        own: columns.flatMap((column, at): [string, string][] =>
          column && PLATFORMS.includes(column) ? [[column, cells[at] ?? '']] : [],
        ),
      },
      today,
    )
    const note = [cell('note'), ...(names ? [] : cells.slice(COLUMNS.length)), ...notes].filter(Boolean).join('\n')
    for (const [at, text] of cells.entries()) {
      if (names && text && !columns[at]) unused.add(oneLine(names[at] ?? '') || `第 ${at + 1} 列`)
    }

    // 片名空着的，是合并过的单元格，算上一行的。
    const same = title
      ? films.find((film) => film.title === title && (!film.place || !place || film.place === place))
      : films.at(-1)
    if (!same) {
      films.push({ title, place, posts, note, rows: 1 })
      continue
    }
    const had = new Set(same.posts.map((post) => JSON.stringify(post)))
    same.posts.push(...posts.filter((post) => !had.has(JSON.stringify(post))))
    same.place = append(same.place, place, '；')
    same.note = append(same.note, note, '\n')
    same.rows += 1
  }
  return { films, unused: [...unused] }
}

/** 接在后面，已经有的不重复。 */
const append = (old: string, more: string, gap: string): string =>
  [...new Set([...old.split(gap), ...more.split(gap)])].filter(Boolean).join(gap)

/** 一行一行、一格一格分开。格子里有换行或者制表符时，整格用引号括着，里面的引号写两个。 */
function rowsOf(text: string): string[][] {
  const rows: string[][] = [[]]
  for (const [, quoted, plain, end] of text.matchAll(/(?:"([^"]*(?:""[^"]*)*)"|([^\t\r\n]*))(\t|\r?\n|\r|$)/gy)) {
    rows.at(-1)!.push((quoted?.replaceAll('""', '"') ?? plain!).trim())
    if (end === '') break
    if (end !== '\t') rows.push([])
  }
  return rows.filter((row) => row.some(Boolean))
}

/** 每一列是什么，没有用到的是 null。 */
function columnsOf(row: string[]): (string | null)[] {
  // 「*片名」「链接（抖音）」这样的，只看中间的名字。
  const names = row.map((name) => usual(name.replace(/\s|[（(][^（()）]*[）)]|[*＊:：]/g, '')))
  const columns = names.map((name) => OWN.exec(name)?.[1] ?? null)
  for (const [column, looks] of HEADERS) {
    const at = names.findIndex((name, index) => !columns[index] && looks.test(name))
    if (at >= 0 && !columns.includes(column)) columns[at] = column
  }
  return columns
}

/** 像表头的字，片子那几行里也会有，所以要认出两列。紧跟在表头下面的，每一格都认得出，就是第二层。 */
function isHeader(row: string[], isUnderHeader = false): boolean {
  const columns = columnsOf(row)
  // 没有片名那一列时，「网盘」「抖音」不算数：片子那几行里就是这么写的。
  const isTitled = columns.includes('title')
  const sure = columns.filter((column) => column && (isTitled || !['place', ...PLATFORMS].includes(column)))
  return sure.length > 1 || (isUnderHeader && row.every((name, at) => !name || columns[at]))
}
