import type { Post, WorkInput } from '@juben/contract'

const TEXTS = ['title', 'place', 'note'] as const

export interface Merged {
  work: WorkInput
  /** 自己没动过的几格，有换成对方填的。 */
  isReplaced: boolean
  /** 发到了哪，两个人都改过，合在了一起。 */
  isJoined: boolean
  /** 两个人都改过的几格留着自己的，这里是对方写的。 */
  clashes: Partial<Record<(typeof TEXTS)[number], string>>
}

/** 两个人从同一个样子 `before` 改起，各改各的，合在一起。 */
export function mergeWork(before: WorkInput, mine: WorkInput, theirs: WorkInput): Merged {
  const merged: Merged = { work: { ...mine }, isReplaced: false, isJoined: false, clashes: {} }
  for (const key of TEXTS) {
    if (theirs[key] === before[key] || theirs[key] === mine[key]) continue
    if (mine[key] === before[key]) {
      merged.work[key] = theirs[key]
      merged.isReplaced = true
    } else merged.clashes[key] = theirs[key]
  }
  if (!isSame(theirs.posts, before.posts) && !isSame(theirs.posts, mine.posts)) {
    merged.work.posts = joinPosts(before.posts, mine.posts, theirs.posts)
    if (isSame(mine.posts, before.posts)) merged.isReplaced = true
    else merged.isJoined = true
  }
  return merged
}

function joinPosts(before: Post[], mine: Post[], theirs: Post[]): Post[] {
  // 自己去掉了的也去掉。对方改过的那一条留着，不然刚填的链接会跟着没了。
  const joined = theirs.filter((post) => has(mine, post) || !has(before, post))
  for (const post of mine) {
    if (has(before, post)) continue
    const at = joined.findIndex((one) => fits(one, post))
    const { url = '', date = '' } = joined[at] ?? {}
    joined.splice(at < 0 ? joined.length : at, 1, { ...post, url: post.url || url, date: post.date || date })
  }
  return joined
}

const isOne = (a: Post, b: Post | undefined): boolean =>
  a.platform === b?.platform && a.url === b.url && a.date === b.date
const isSame = (a: Post[], b: Post[]): boolean => a.length === b.length && a.every((post, at) => isOne(post, b[at]))
const has = (posts: Post[], one: Post): boolean => posts.some((post) => isOne(post, one))
/** 说的是不是同一条：同一个平台，两边都写了的地方一样。 */
const fits = (a: Post, b: Post): boolean =>
  a.platform === b.platform && (!a.url || !b.url || a.url === b.url) && (!a.date || !b.date || a.date === b.date)
