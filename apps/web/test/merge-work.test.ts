import type { Post, WorkInput } from '@juben/contract'
import { expect, it } from 'vitest'
import { mergeWork } from '../src/lib/merge-work.ts'

const post = (platform: string, url = '', date = ''): Post => ({ platform, url, date })
const before: WorkInput = { title: '好运', place: 'NAS', posts: [post('抖音')], note: '' }
/** 两个人从同一个样子改起，各改各的。 */
const merge = (mine: Partial<WorkInput>, theirs: Partial<WorkInput>) =>
  mergeWork(before, { ...before, ...mine }, { ...before, ...theirs })
const posts = (mine: Post[], theirs: Post[]) => merge({ posts: mine }, { posts: theirs })

it('各改各的几格，两边都留下', () => {
  expect(merge({ place: '云盘' }, { note: '横版' })).toEqual({
    work: { ...before, place: '云盘', note: '横版' },
    isReplaced: true,
    isJoined: false,
    clashes: {},
  })
})

it('都改了同一格，留着自己的，说得出对方写的是什么', () => {
  expect(merge({ title: '好运到了', place: '云盘' }, { title: '好运来', place: '' })).toEqual({
    work: { ...before, title: '好运到了', place: '云盘' },
    isReplaced: false,
    isJoined: false,
    clashes: { title: '好运来', place: '' },
  })
})

it('改成了一样的，或者只有自己改过，什么都不用说', () => {
  const quiet = { isReplaced: false, isJoined: false, clashes: {} }
  const mine = { place: '云盘', posts: [post('小红书'), post('抖音')] }
  expect(merge(mine, mine)).toEqual({ work: { ...before, ...mine }, ...quiet })
  expect(merge(mine, {})).toEqual({ work: { ...before, ...mine }, ...quiet })
})

it('发到了哪，两边加的都留下，去掉的都去掉', () => {
  const start = { ...before, posts: [post('抖音'), post('快手'), post('B站')] }
  const merged = mergeWork(
    start,
    { ...start, posts: [post('抖音'), post('B站'), post('视频号')] },
    { ...start, posts: [post('抖音'), post('快手'), post('微博')] },
  )
  expect(merged).toMatchObject({ isJoined: true, isReplaced: false })
  expect(merged.work.posts).toEqual([post('抖音'), post('微博'), post('视频号')])
})

it('说的是同一条的合成一条，对不上的两条都留着', () => {
  const [link, other] = ['https://v.douyin.com/a/', 'https://v.douyin.com/b/']
  // 一个填了链接，一个填了日期。
  expect(posts([post('抖音', link)], [post('抖音', '', '2026-12-30')]).work.posts).toEqual([
    post('抖音', link, '2026-12-30'),
  ])
  expect(posts([post('抖音', link)], [post('抖音', other)]).work.posts).toEqual([
    post('抖音', other),
    post('抖音', link),
  ])
  const [early, late] = [post('抖音', '', '2026-12-29'), post('抖音', '', '2026-12-30')]
  expect(posts([early], [late]).work.posts).toEqual([late, early])
  // 自己去掉的那一条，对方刚填了链接：不能跟着没了。
  expect(posts([], [post('抖音', link)]).work.posts).toEqual([post('抖音', link)])
  expect(posts([post('抖音', link)], []).work.posts).toEqual([post('抖音', link)])
})
