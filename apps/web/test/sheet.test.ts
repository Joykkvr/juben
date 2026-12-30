import { expect, it } from 'vitest'
import { readSheet } from '../src/lib/sheet.ts'

const TODAY = new Date(2026, 11, 30)
const read = (...rows: string[]) => readSheet(rows.join('\n'), TODAY)
const films = (...rows: string[]) => read(...rows).films
const post = (platform: string, url = '', date = '') => ({ platform, url, date })
const [DOUYIN, XHS] = ['https://v.douyin.com/a/', 'http://xhslink.com/c3']

it('没有表头，按片名、成片在哪、平台、链接、日期、备注的顺序认；空行不算', () => {
  expect(
    films(
      '好运到了\t飞书云盘/好运.mp4\t抖音\thttps://v.douyin.com/a/\t2026/12/30\t横版\r',
      '\t\t\r',
      '年夜饭\tNAS\r',
      '',
    ),
  ).toEqual([
    {
      title: '好运到了',
      place: '飞书云盘/好运.mp4',
      posts: [post('抖音', 'https://v.douyin.com/a/', '2026-12-30')],
      note: '横版',
      rows: 1,
    },
    { title: '年夜饭', place: 'NAS', posts: [], note: '', rows: 1 },
  ])
  // 多出来的列也算备注。
  expect(films('好运\tNAS\t\t\t\t横版\t小林')).toMatchObject([{ note: '横版\n小林' }])
  // 左边空着一列的，整块往左挪。
  expect(films('\t好运\tNAS', '\t\t\t抖音')).toMatchObject([{ title: '好运', place: 'NAS', posts: [post('抖音')] }])
  // 那一列写着序号的也一样。
  expect(films('1\t好运\tNAS', '2\t回家\tNAS')).toMatchObject([{ title: '好运', place: 'NAS' }, { title: '回家' }])
  expect(films('')).toEqual([])
})

it('第一行是表头，就按名字找，顺序随意；没有用到的列说得出来', () => {
  expect(
    read(
      '发布日期\t序号\t视频名称\t发布平台\t视频链接\t存放位置\t负责人\t备注说明',
      '2026-12-30\t1\t好运\t抖音\thttps://v.douyin.com/a/\tNAS/好运.mp4\t小林\t横版',
    ),
  ).toEqual({
    films: [
      {
        title: '好运',
        place: 'NAS/好运.mp4',
        posts: [post('抖音', 'https://v.douyin.com/a/', '2026-12-30')],
        note: '横版',
        rows: 1,
      },
    ],
    unused: ['序号', '负责人'],
  })
  // 这些名字指的是成片在哪，不是发布的链接。
  for (const name of ['成片在哪', '网盘链接', '成片链接', '成片下载链接', '文件路径', 'NAS 路径', '视频文件']) {
    expect(films(`片名\t${name}`, '好运\thttps://pan.example.com/1'), name).toMatchObject([
      { title: '好运', place: 'https://pan.example.com/1', posts: [] },
    ])
  }
  // 同一种的第二列也没有用到。
  expect(read('片名\t成片在哪\t剧本', '好运到了\tNAS\t好运')).toMatchObject({
    films: [{ title: '好运到了' }],
    unused: ['剧本'],
  })
  // 片子那几行里也会有像表头的字，不能把第一部当成表头丢掉。
  for (const row of ['一个标题\tNAS', '年夜饭\t飞书云盘\t抖音\t没有链接\t12/30\t说明见群', '标题\t群文件夹']) {
    const [title, place] = row.split('\t')
    expect(films(row), row).toMatchObject([{ title, place }])
  }
  // 认不出哪一列是片名时，后面会说片名是空的，也看得到是哪一列没有用到。
  expect(read('短剧\t平台\t链接\t发布日期', '好运\t抖音\t\t12/30')).toMatchObject({
    films: [{ title: '' }],
    unused: ['短剧'],
  })
})

it('公司里现成的表，表头写法不一样，也挑得对列', () => {
  const link = DOUYIN
  const pan = 'https://pan.baidu.com/s/1'
  const tables: [string, string, object][] = [
    // 参考视频的链接不是发出去的那一条。
    [
      '选题\t参考链接\t发布平台\t发布链接',
      `好运\thttps://v.douyin.com/ref/\t抖音\t${link}`,
      { posts: [post('抖音', link)] },
    ],
    ['剧名\t制作日期\t平台', '好运\t2026/12/1\t抖音', { posts: [post('抖音')] }],
    // 清单页自己的说法。
    [
      '片名\t成片在哪\t发到了哪\t哪天发的',
      '好运\tNAS\t抖音\t12/30',
      { place: 'NAS', posts: [post('抖音', '', '2026-12-30')] },
    ],
    // 有好几个「名」时，片子的名字才是片名。
    ['账号名称\t视频标题\t视频链接', `清河小馆\t好运\t${link}`, { posts: [post('', link)] }],
    ['姓名\t项目名\t片名\t成片在哪', '小林\t热点\t好运\tNAS', { place: 'NAS' }],
    ['选题\t标题\t平台', '元旦\t好运\t抖音', { posts: [post('抖音')] }],
    // 哪天做完的不是哪天发的。
    [
      '片名\t完成日期\t平台\t发布时间',
      '好运\t2026/12/1\t抖音\t2026/12/30',
      { posts: [post('抖音', '', '2026-12-30')] },
    ],
    ['片名\t发布时间\t发布日期\t平台', '好运\t18:00\t12/30\t抖音', { posts: [post('抖音', '', '2026-12-30')] }],
    // 网盘的链接说的是成片在哪，不是发出去的那一条。
    ['片名\t百度网盘链接\t作品链接', `好运\t${pan}\t${link}`, { place: pan, posts: [post('', link)] }],
    ['片名\t素材位置\t成片位置', '好运\t小林的电脑\tNAS', { place: 'NAS' }],
    [
      '*片名\t成片在哪（NAS 或云盘）\t发布 平台\t链接(抖音)',
      `好运\tNAS\t抖音\t${link}`,
      { posts: [post('抖音', link)] },
    ],
    // 最上面还有一行大标题。
    ['2026 年成品清单\t更新于 12/30\n片名\t成片在哪', '好运\tNAS', { place: 'NAS' }],
  ]
  for (const [header, row, film] of tables) {
    expect(films(header, row), header).toMatchObject([{ title: '好运', ...film }])
  }
  // 分两层的，上面一层合并过。
  const below = '\t\t平台\t链接\t日期\t'
  expect(read('片名\t成片位置\t发布情况\t\t\t备注', below, `好运\tNAS\t抖音\t${link}\t12/30\t横版`)).toEqual({
    films: [{ title: '好运', place: 'NAS', posts: [post('抖音', link, '2026-12-30')], note: '横版', rows: 1 }],
    unused: [],
  })
  expect(films('片名\t发布链接\t', '\t抖音\t小红书', `好运\t${link}\t${XHS}`)).toMatchObject([
    { posts: [post('抖音', link), post('小红书', XHS)] },
  ])
  // 接着又贴了一张，第二张有自己的表头。
  expect(films('片名\t成片在哪', '好运\tNAS', '片名\t平台', '回家\t抖音')).toMatchObject([
    { title: '好运', place: 'NAS' },
    { title: '回家', place: '', posts: [post('抖音')] },
  ])
})

it('一个平台一列的：格子里写着链接、日期，或者打了个勾', () => {
  expect(
    films(
      '片名\t成片在哪\t抖音\t小红书\t视频号\t哔哩哔哩\t微博\t快手',
      `好运\tNAS\t${DOUYIN}\t12/30\t√\t未发\t已发，限流了\t1.2w`,
    ),
  ).toMatchObject([
    {
      title: '好运',
      place: 'NAS',
      posts: [post('抖音', DOUYIN), post('小红书', '', '2026-12-30'), post('视频号'), post('微博'), post('快手')],
      note: '还没发到B站\n微博：已发，限流了\n快手：1.2w',
    },
  ])
  // 链接、日期分开写的合在一起；没有自己的日期，就用公共的那一列。
  expect(
    films('片名\t发布日期\t抖音链接\t抖音发布时间\t小红书链接', `好运\t12/30\t${DOUYIN}\t12/29\t${XHS}`),
  ).toMatchObject([{ posts: [post('抖音', DOUYIN, '2026-12-29'), post('小红书', XHS, '2026-12-30')], note: '' }])
})

it('写着还没发的，不算发过，打算发到哪记在备注里；有链接的一定发了', () => {
  for (const [header, row] of [
    ['片名\t平台\t日期', '好运\t抖音\t待发布'],
    ['片名\t平台\t链接', '好运\t抖音\t未发布'],
    ['片名\t平台\t发布状态', '好运\t抖音\t审核中'],
    ['片名\t平台\t是否发布', '好运\t抖音\t否'],
    ['片名\t抖音\t状态', '好运\t√\t还没发'],
  ] as const) {
    expect(films(header, row), row).toMatchObject([{ posts: [], note: '还没发到抖音' }])
  }
  expect(films('片名\t平台\t状态\t日期', '好运\t抖音、小红书\t准备发\t2027/1/5')).toMatchObject([
    { posts: [], note: '还没发到抖音、小红书\n日期：2027/1/5' },
  ])
  expect(films('片名\t平台\t链接\t状态', `好运\t抖音、小红书\t${DOUYIN}\t待发布`)).toMatchObject([
    { posts: [post('抖音', DOUYIN)], note: '还没发到小红书' },
  ])
  // 日子还没到，就是还没发。
  expect(films('好运\tNAS\t抖音、小红书\t\t12/28、2027/1/5')).toMatchObject([
    { posts: [post('抖音', '', '2026-12-28')], note: '还没发到小红书' },
  ])
  expect(films('片名\t抖音\t小红书', `好运\t${DOUYIN}\t2027/1/5`)).toMatchObject([
    { posts: [post('抖音', DOUYIN)], note: '还没发到小红书\n小红书：2027/1/5' },
  ])
  // 状态说的是别的事，留在备注里。
  for (const [state, note] of [
    ['已发布', ''],
    ['√', ''],
    ['限流', '状态：限流'],
  ] as const) {
    expect(films('片名\t平台\t状态', `好运\t抖音\t${state}`), state).toMatchObject([{ posts: [post('抖音')], note }])
  }
})

it('没有用到的列都说得出来，没写名字的说是第几列，空着的不提', () => {
  expect(read('片名\t负责人\t成片在哪\t\t时长', '好运\t小林\tNAS\t横版\t\t1.2w', '回家\t\tNAS')).toEqual({
    films: [
      { title: '好运', place: 'NAS', posts: [], note: '', rows: 1 },
      { title: '回家', place: 'NAS', posts: [], note: '', rows: 1 },
    ],
    unused: ['负责人', '第 4 列', '第 6 列'],
  })
  expect(read('2026 年成品清单', '负责：小林\t更新于 12/30', '片名\t成片在哪', '好运\tNAS').unused).toEqual([
    '表头上面的 2 行',
  ])
})

it('平台那一格里连着写了链接的，也认得出来', () => {
  expect(films('好运\tNAS\t"抖音：https://v.douyin.com/a/\n小红书：http://xhslink.com/b\n视频号：已发"')).toMatchObject(
    [{ posts: [post('抖音', 'https://v.douyin.com/a/'), post('小红书', 'http://xhslink.com/b'), post('视频号')] }],
  )
  expect(films('好运\tNAS\t7.43 复制打开抖音，看看【清河小馆】 https://v.douyin.com/a/ 12/30')).toMatchObject([
    { posts: [post('抖音', 'https://v.douyin.com/a/')] },
  ])
  expect(films('好运\tNAS\thttps://www.example.com/1')).toMatchObject([
    { posts: [post('', 'https://www.example.com/1')] },
  ])
  expect(films(`好运\tNAS\t抖音大号：${DOUYIN}；自家网站：https://www.example.com/1`)).toMatchObject([
    { posts: [post('抖音大号', DOUYIN), post('自家网站', 'https://www.example.com/1')], note: '' },
  ])
  // 日期、发没发也一样。
  expect(films('好运\tNAS\t抖音12/29、小红书 12/30（重发）、b站（未发）|视频号')).toMatchObject([
    {
      posts: [post('抖音', '', '2026-12-29'), post('小红书', '', '2026-12-30'), post('视频号')],
      note: '还没发到b站\n小红书：12/30（重发）',
    },
  ])
  expect(films(`好运\tNAS\t抖音 视频号 ${DOUYIN}`)).toMatchObject([{ posts: [post('抖音', DOUYIN), post('视频号')] }])
  expect(films('好运\tNAS\t未发（客户不让）')).toMatchObject([{ posts: [], note: '平台：未发（客户不让）' }])
})

it('同一部占了好几行的合成一部，说得出是几行：合并过的单元格，和重复写的片名', () => {
  const two = [post('抖音', '', '2026-12-30'), post('小红书', '', '2026-12-29')]
  const first = '好运\tNAS\t抖音\t\t12/30\t横版'
  expect(films(first, '\t\t小红书\t\t12/29\t竖版')).toEqual([
    { title: '好运', place: 'NAS', posts: two, note: '横版\n竖版', rows: 2 },
  ])
  // 一模一样的那一行，平台不记两遍。
  expect(films(first, '年夜饭\tNAS', '好运\tNAS\t小红书\t\t12/29\t横版', first)).toEqual([
    { title: '好运', place: 'NAS', posts: two, note: '横版', rows: 3 },
    { title: '年夜饭', place: 'NAS', posts: [], note: '', rows: 1 },
  ])
  // 名字一样，成片在两个地方，是两部。
  expect(films('好运\tNAS/2025\t抖音', '好运\tNAS/2026\t抖音')).toHaveLength(2)
  // 第一行就没有片名，也不能悄悄丢掉。
  expect(films('\tNAS\t抖音', '年夜饭\tNAS')).toMatchObject([{ title: '', place: 'NAS' }, { title: '年夜饭' }])
})

it('格子里有换行、制表符和引号', () => {
  expect(films('"第一行\n第二行"\t"他说""好"""\t抖音\t"好运到了\nhttps://v.douyin.com/a/ 复制"\t\t"甲\n乙"')).toEqual([
    {
      title: '第一行 第二行',
      place: '他说"好"',
      posts: [post('抖音', 'https://v.douyin.com/a/')],
      note: '甲\n乙',
      rows: 1,
    },
  ])
  // 只是用引号开头，不是整格括起来的。
  expect(films('"好运"到了\tNAS')).toMatchObject([{ title: '"好运"到了', place: 'NAS' }])
})

it('日期的几种写法；没写年份的算最近过去的那一天', () => {
  const dates = {
    '2026/12/30': '2026-12-30',
    '2026-1-5': '2026-01-05',
    '2026.12.30': '2026-12-30',
    '2026年12月30日': '2026-12-30',
    '2026年12月30日 星期三': '2026-12-30',
    '20261230': '2026-12-30',
    '26/12/30': '2026-12-30',
    '26年12月30日': '2026-12-30',
    '2026/12/30 18:05:00': '2026-12-30',
    '12月30日（周三） 18:05': '2026-12-30',
    '12月30日': '2026-12-30',
    '12/31': '2025-12-31',
    '1.5': '2026-01-05',
    今天: '',
    '2026/2/30': '',
    '12/30/2024': '',
    '12/30-12/31': '',
    '1.2w': '',
    '12月30日晚上8点半': '2026-12-30',
    '46386': '',
  }
  for (const [typed, date] of Object.entries(dates)) {
    const [film] = films(`好运\tNAS\t抖音\t\t${typed}`)
    expect(film!.posts, typed).toEqual([post('抖音', '', date)])
    // 认不出来的、后面还有话的放进备注，不丢。
    expect(film!.note, typed).toBe(date && !typed.endsWith('半') ? '' : `日期：${typed}`)
  }
})

it('链接、日期旁边还写了话的，放进备注；整段分享的话不算', () => {
  expect(films('好运\tNAS\t抖音\t\t12/30（删了重发，原来的是 12/28）')).toMatchObject([
    { posts: [post('抖音', '', '2026-12-30')], note: '日期：12/30（删了重发，原来的是 12/28）' },
  ])
  const besides: [string, string][] = [
    [`${DOUYIN} 已限流，别投`, '链接：已限流，别投'],
    [`链接: ${DOUYIN} 提取码: q3kd`, '链接: 提取码: q3kd'],
    [`抖音：${DOUYIN}`, ''],
    [`（${DOUYIN}）已发`, ''],
    // 说的是另一家，和网址对不上。
    [`${DOUYIN} 视频号也发了`, '链接：视频号也发了'],
    [`7.43 复制打开抖音，看看【清河小馆】好运 # 元旦 ${DOUYIN} 12/30 k@P.xS :5pm`, ''],
  ]
  for (const [url, note] of besides) {
    expect(films(`好运\tNAS\t抖音\t${url}`), url).toMatchObject([{ posts: [post('抖音', DOUYIN)], note }])
  }
})

it('认不出的链接、没有平台的日期放进备注；空着的、写着没有的不算', () => {
  for (const lost of ['见群里', 'https://[a']) {
    expect(films(`好运\tNAS\t抖音\t${lost}`)).toMatchObject([{ posts: [post('抖音')], note: `链接：${lost}` }])
  }
  expect(films('好运\tNAS\t\t\t2026/12/30\t横版')).toMatchObject([{ posts: [], note: '横版\n日期：2026/12/30' }])
  const none = ['无', '暂无', '没有', '-', '——', '/', 'N/A', '#N/A', '未知']
  for (const nothing of [...none, '未发布', '没发', '还没发', '尚未发布', '待发', '不发', '准备发', '审核中']) {
    expect(films(`好运\tNAS\t${nothing}\t${nothing}\t${nothing}`), nothing).toEqual([
      { title: '好运', place: 'NAS', posts: [], note: '', rows: 1 },
    ])
  }
  for (const nothing of [...none, '待定', '未完成', '剪辑中']) {
    expect(films(`好运\t${nothing}\t抖音\t没有链接`), nothing).toMatchObject([
      { place: '', posts: [post('抖音')], note: '' },
    ])
  }
})

it('一格里写了几个平台、几个链接，按网址对上；没写平台的留着给后面认', () => {
  expect(
    films('好运\tNAS\t抖音大号、小红书/视频号\thttp://xhslink.com/a https://v.douyin.com/b/\t2026/12/30'),
  ).toMatchObject([
    {
      posts: [
        post('抖音大号', 'https://v.douyin.com/b/', '2026-12-30'),
        post('小红书', 'http://xhslink.com/a', '2026-12-30'),
        post('视频号', '', '2026-12-30'),
      ],
    },
  ])
  expect(films('好运\tNAS\t自家网站\thttps://www.example.com/1')).toMatchObject([
    { posts: [post('自家网站', 'https://www.example.com/1')] },
  ])
  expect(films('好运\tNAS\t\thttps://v.douyin.com/a/')).toMatchObject([
    { posts: [post('', 'https://v.douyin.com/a/')] },
  ])
  expect(films('好运\tNAS\t抖音\thttps://v.douyin.com/a/ http://xhslink.com/b')).toMatchObject([
    { posts: [post('抖音', 'https://v.douyin.com/a/'), post('', 'http://xhslink.com/b')] },
  ])
  // 写着抖音，链接是小红书的，分不清哪个对，两样都留着。
  expect(films(`好运\tNAS\t抖音\t${XHS}`)).toMatchObject([{ posts: [post('抖音'), post('', XHS)] }])
})

it('剩下的个数一样，就按顺序一个对一个；日期也是', () => {
  const [one, two] = ['https://v.douyin.com/a1/', 'https://v.douyin.com/b2/']
  expect(films(`好运\tNAS\t抖音大号、抖音小号\t${one},${two}\t12/28、12/30`)).toMatchObject([
    { posts: [post('抖音大号', one, '2026-12-28'), post('抖音小号', two, '2026-12-30')], note: '' },
  ])
  expect(films(`好运\tNAS\t抖音、哔哩哔哩\t${one}；https://b23.tv/x`)).toMatchObject([
    { posts: [post('抖音', one), post('哔哩哔哩', 'https://b23.tv/x')] },
  ])
  // 都认得时，空格也算分开；不认得的，空格可能就是名字里的。括号里的不分。
  expect(films('好运\tNAS\t抖音 小红书\t\t12/30')).toMatchObject([
    { posts: [post('抖音', '', '2026-12-30'), post('小红书', '', '2026-12-30')] },
  ])
  expect(films('好运\tNAS\t清河小馆 抖音号，视频号（大号/小号）')).toMatchObject([
    { posts: [post('清河小馆 抖音号'), post('视频号（大号/小号）')] },
  ])
  // 对不上的，第一个日期给大家用，原话留着。
  expect(films('好运\tNAS\t抖音\t\t12/28、12/30')).toMatchObject([
    { posts: [post('抖音', '', '2026-12-28')], note: '日期：12/28、12/30' },
  ])
})
