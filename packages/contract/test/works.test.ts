import { expect, it } from 'vitest'
import { findLinks, MAX_POSTS, workInput } from '../src/index.ts'

const empty = { platform: '', url: '', date: '' }
const film = { title: '好运到了', place: '飞书云盘/热点/好运.mp4', posts: [empty], note: '' }

const problems = (change: object) =>
  workInput.safeParse({ ...film, ...change }).error?.issues.map(({ path, message }) => [path.join('.'), message])

it('手机里「复制链接」给的是一整段话，从里面找出网址，再认出是哪家', () => {
  const found = [
    ['7.43 复制打开抖音，看看【清河小馆】好运到了 # 元旦 https://v.douyin.com/iAbC-12_/ 12/30 k@P.xS :5pm', '抖音'],
    ['好运到了 http://xhslink.com/a/AbCd12，复制本条信息，打开【小红书】App查看！', '小红书'],
    ['https://www.xiaohongshu.com/explore/66f0?xsec_token=AB%3D&source=web', '小红书'],
    ['【好运到了-哔哩哔哩】 https://b23.tv/AbCdEf1', 'B站'],
    ['https://v.kuaishou.com/AbC1 好运到了\n点击链接，打开快手观看', '快手'],
    ['https://m.weibo.cn/status/123', '微博'],
    // 热点机器人表格里的抖音链接都是这样的。
    ['https://www.iesdouyin.com/share/video/7381/?from=1', '抖音'],
    // 没见过的写网站名，像抖音但不是的不能认错。
    ['https://www.example.com/v/1', 'example.com'],
    ['https://douyin.com.example.com/v/1', 'douyin.com.example.com'],
    ['https://www.notdouyin.com/v/1', 'notdouyin.com'],
  ].map(([said, platform]) => {
    const [post] = workInput.parse({ ...film, posts: [{ ...empty, url: said }] }).posts
    expect(post!.platform, said).toBe(platform)
    return post!.url
  })
  expect(found.slice(0, 5)).toEqual([
    'https://v.douyin.com/iAbC-12_/',
    'http://xhslink.com/a/AbCd12',
    'https://www.xiaohongshu.com/explore/66f0?xsec_token=AB%3D&source=web',
    'https://b23.tv/AbCdEf1',
    'https://v.kuaishou.com/AbC1',
  ])
})

it('网址外面的括号、引号，后面的标点都不算；挨着的两个网址分得开', () => {
  const link = 'https://v.douyin.com/a1/'
  for (const said of [
    `(${link})`,
    `"${link}"`,
    `<${link}>`,
    `见${link}。`,
    `${link}, 12/30`,
    `${link},http://xhslink.com/c3`,
  ]) {
    expect(findLinks(said)[0], said).toBe(link)
  }
  expect(findLinks(`${link},http://xhslink.com/c3 https://[a https://`)).toEqual([link, 'http://xhslink.com/c3'])
  // 网址里面带着的不能断开。
  const long = 'https://example.com/a,b;c(1).html?to=https://example.com/b&x=[1]#d'
  expect(findLinks(long)).toEqual([long])
})

it('自己写了平台的不改，空着的那几行去掉；整理过的再整理一遍不变', () => {
  const typed = {
    title: ' 好运到了 ',
    place: ' ',
    posts: [
      { platform: '抖音小号', url: ' https://v.douyin.com/a/ ', date: '2026-12-30' },
      { ...empty, platform: ' ' },
      { ...empty, platform: '视频号' },
    ],
    note: ' 横版 ',
  }
  const kept = workInput.parse(typed)
  expect(kept).toEqual({
    title: '好运到了',
    place: '',
    posts: [
      { platform: '抖音小号', url: 'https://v.douyin.com/a/', date: '2026-12-30' },
      { platform: '视频号', url: '', date: '' },
    ],
    note: '横版',
  })
  expect(workInput.parse(kept)).toEqual(kept)

  // 网站名很长时，页面整理好的，主机也要收。
  const long = { ...film, posts: [{ ...empty, url: `https://${'very-long-name.'.repeat(5)}com/1` }] }
  expect(workInput.parse(workInput.parse(long)).posts).toHaveLength(1)
})

it('哪里不对说得清，而且指得出是哪一格', () => {
  expect(problems({ title: ' ' })).toEqual([['title', '片名不能为空']])
  expect(problems({ place: ' ' })).toEqual([['place', '成片在哪和发到了哪，至少填一样']])
  expect(problems({ posts: [empty, { ...empty, date: '2026-12-30' }] })).toEqual([['posts.1.platform', '平台不能为空']])
  expect(problems({ posts: Array.from({ length: MAX_POSTS + 1 }, () => ({ ...empty, platform: '抖音' })) })).toEqual([
    ['posts', '一部片子最多填 20 个平台'],
  ])
  for (const url of ['见群里', 'www.douyin.com/video/1', 'javascript:alert(1)', 'https://', 'https://[a']) {
    expect(problems({ posts: [{ ...empty, url }] }), url).toEqual([
      ['posts.0.url', '里面没有找到网址，网址是 http 开头的'],
    ])
  }
  for (const date of ['12月30日', '2026-02-30']) {
    expect(problems({ posts: [{ ...empty, platform: '抖音', date }] }), date).toEqual([
      ['posts.0.date', '日期要写成 2026-12-30 这样'],
    ])
  }
  expect(problems({ place: '长'.repeat(501), note: '长'.repeat(501) })).toEqual([
    ['place', '成片在哪最多 500 个字'],
    ['note', '备注最多 500 个字'],
  ])
})
