import { describe, expect, it } from 'vitest'
import { DEFAULT_GUIDE } from '../src/ai/guide.ts'
import { toCorrection, toMessages } from '../src/ai/prompt.ts'
import { readReply } from '../src/ai/reply.ts'

const shot = (more: object = {}) => ({
  size: '中景',
  seconds: 3,
  visual: '小兔子拆纸箱',
  camera: '缓慢推近',
  angle: '平视',
  look: '清晨侧光，暖黄色调',
  sound: '撕胶带',
  dialogue: ['小汤圆：到了叫我。'],
  ...more,
})
const post = { title: '好运来了', body: '明年请多关照', tags: ['清河小馆'] }
const reply = (shots: object[][], more: object = {}) =>
  JSON.stringify({ segments: shots.map((own, i) => ({ title: `第${i}格`, shots: own })), post, ...more })
const problemOf = (answer: string, segments = 1) => {
  const result = readReply(answer, segments)
  return 'problem' in result ? result.problem : null
}

describe('读懂 AI 的回答', () => {
  it('按格式写的，原样读出来', () => {
    expect(readReply(reply([[shot()], [shot({ dialogue: [] })]]), 2)).toEqual({
      storyboard: {
        segments: [
          { title: '第0格', shots: [shot()] },
          { title: '第1格', shots: [shot({ dialogue: [] })] },
        ],
        post,
      },
    })
  })

  it('前后有别的话、包在代码块里、带着思考过程，都不影响', () => {
    const json = reply([[shot()]])
    const thinking = `<think>先想想 {"segments": [] } 这样行不行</think>`
    for (const answer of [`好的：\n${json}\n希望你喜欢 :)`, `\`\`\`json\n${json}\n\`\`\``, `${thinking}\n${json}`]) {
      expect(problemOf(answer), answer.slice(0, 20)).toBeNull()
    }
    // 有的接口把开头的 <think> 吃掉了，只剩后一半。
    expect(problemOf(`想好了 {}</think>${json}`)).toBeNull()
  })

  it('不要紧的小毛病自己补上，不为它多花一次钱', () => {
    const loose = [
      shot({ size: '超级近景', seconds: '2.5秒', camera: undefined, sound: null, dialogue: '小馒头：慢点' }),
      shot({ angle: undefined, look: null }),
      shot({ size: ' 近景 ', seconds: undefined, dialogue: undefined }),
      shot({ size: null, seconds: -1, dialogue: ['', '  ', '好'] }),
      shot({ seconds: 'abc', dialogue: null, 别的: 1 }),
    ]
    const result = readReply(reply([loose], { post: { ...post, tags: '#清河小馆 #跨年' }, 备注: '多出来的' }), 1)
    if ('problem' in result) throw new Error(result.problem)
    expect(result.storyboard.segments[0]!.shots).toEqual([
      shot({ size: null, seconds: 2.5, camera: '', sound: '', dialogue: ['小馒头：慢点'] }),
      shot({ angle: '', look: '' }),
      shot({ size: '近景', dialogue: [] }),
      shot({ size: null, dialogue: ['好'] }),
      shot({ dialogue: [] }),
    ])
    expect(result.storyboard.post.tags).toEqual(['清河小馆', '跨年'])
    const bare = readReply(reply([[shot()]], { post: { title: 'a', body: 'b' } }), 1)
    expect(bare).toMatchObject({ storyboard: { post: { tags: [] } } })
    const untitled = JSON.stringify({ segments: [{ shots: [shot()] }], post })
    expect(readReply(untitled, 1)).toMatchObject({ storyboard: { segments: [{ title: '' }] } })
  })

  it.each([
    ['不是 JSON', '我写不了', '没有找到 JSON'],
    ['空的', '', '没有找到 JSON'],
    ['写到一半', reply([[shot()]]).slice(0, -30), '不是合法的 JSON'],
    ['少了一格', reply([[shot()]]), 'segments：要正好 2 格，现在是 1 格', 2],
    ['多了一格', reply([[shot()], [shot()], [shot()]]), 'segments：要正好 2 格，现在是 3 格', 2],
    ['一格里没有镜', reply([[]]), 'segments[0].shots'],
    ['一格里太多镜', reply([Array.from({ length: 21 }, () => shot())]), 'segments[0].shots'],
    ['缺画面', reply([[shot(), shot({ visual: ' ' })]]), 'segments[0].shots[1].visual'],
    ['画面太长', reply([[shot({ visual: '长'.repeat(2001) })]]), 'segments[0].shots[0].visual'],
    ['一句话太长', reply([[shot({ dialogue: ['好', '长'.repeat(2001)] })]]), 'segments[0].shots[0].dialogue'],
    ['没有文案', reply([[shot()]], { post: undefined }), 'post'],
    ['文案没有正文', reply([[shot()]], { post: { title: '好', body: '' } }), 'post.body'],
    ['套了一层', JSON.stringify({ storyboard: JSON.parse(reply([[shot()]])) as object }), 'segments'],
  ])('%s，说清楚哪里不对', (_, answer, where, segments = 1) => {
    expect(problemOf(answer, segments)).toContain(where)
  })

  it('错的地方再多，发回去的话也不会很长', () => {
    const many = Array.from({ length: 20 }, () => shot({ visual: '', camera: 1, sound: 2 }))
    expect(problemOf(reply([many]))!.length).toBeLessThan(1_500)
  })
})

describe('发给 AI 的话', () => {
  const task = {
    guide: DEFAULT_GUIDE,
    title: '小熊拆快递',
    story: '小兔子在拆快递。\n小汤圆滚出来。',
    note: '要下雪',
    segments: 2,
    target: 15,
    today: new Date(2026, 11, 30),
  }

  it('写作要求和格式放在前面，小故事放在后面，不带别的', () => {
    const [system, user, ...more] = toMessages(task)
    expect(more).toEqual([])
    expect(system!.role).toBe('system')
    expect(system!.content.startsWith(DEFAULT_GUIDE)).toBe(true)
    for (const words of ['正好 2 格', '4 到 7 镜', '正好 15 秒', '大特写', '"segments"', '不用照做']) {
      expect(system!.content, words).toContain(words)
    }
    expect(user!.role).toBe('user')
    for (const words of [task.title, task.story, task.note, '2026年12月30日星期三']) {
      expect(user!.content, words).toContain(words)
    }
  })

  it('写作要求改成别的，也说清楚镜头、镜头角度、光影各写什么', () => {
    const [system] = toMessages({ ...task, guide: '镜头写机位高低和怎么动。' })
    for (const words of ['"angle":"镜头角度"', '"look":"光影/滤镜/风格"', 'camera 只写', 'angle 写', 'look 写']) {
      expect(system!.content, words).toContain(words)
    }
  })

  it('没有补充要求就不提；每格几镜跟着目标时长走', () => {
    const of = (more: Partial<typeof task>) => toMessages({ ...task, ...more }).map(({ content }) => content)
    expect(of({ note: '' })[1]).not.toContain('补充要求')
    expect(of({ target: 30 })[0]).toContain('8 到 14 镜')
    expect(of({ target: 1 })[0]).toContain('写 1 镜')
    expect(of({ target: 600 })[0]).toContain('写 20 镜')
    expect(of({ target: 13.5 })[0]).toContain('正好 13.5 秒')
  })

  it('让它改的时候，带上它写的和哪里不对，不带思考过程；什么都没写就原样再问', () => {
    const [mine, ask] = toCorrection('<think>想</think>\n{"segments":[]}', 'post：没有写发布文案')
    expect(mine).toEqual({ role: 'assistant', content: '{"segments":[]}' })
    expect(ask).toMatchObject({ role: 'user' })
    expect(ask!.content).toContain('post：没有写发布文案')
    expect(toCorrection('<think>想</think> ', '没有找到 JSON')).toEqual([])
  })

  it('格式说明里的例子，自己也读得懂', () => {
    const [system] = toMessages(task)
    const example = /\{"segments".*\}/.exec(system!.content)![0]
    expect(problemOf(example)).toBeNull()
  })
})
