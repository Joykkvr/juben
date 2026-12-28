import { describe, expect, it } from 'vitest'
import { buildOutline, importInto, importMarkdown, scriptSchema } from '../src/index.ts'
import { story } from './story.ts'

const outlineOf = (source: string) => {
  const { doc, defaultTarget } = importMarkdown(source)
  return buildOutline(scriptSchema.nodeFromJSON(doc), defaultTarget)
}

describe('三份六格剧本', () => {
  it.each([
    [1, 31, 19],
    [2, 33, 24],
    [3, 34, 22],
  ])('第 %i 份：6 格、%i 镜，自动认出 %i 镜的景别', (no, shots, sized) => {
    const outline = outlineOf(story(no))
    expect([outline.segmentCount, outline.shotCount]).toEqual([6, shots])
    expect(outline.segments.map((s) => s.totalTenths)).toEqual(Array(6).fill(150))
    expect(outline.segments.every((s) => s.status === 'ok')).toBe(true)
    expect(outline.segments.flatMap((s) => s.shots).filter((s) => s.size)).toHaveLength(sized)
  })
})

describe('识别', () => {
  it('标记的几种写法都认，数字只是写法，镜号重新算', () => {
    const outline = outlineOf(
      ['## A · 出门', '**7（3.5s）**', '甲', '2(4秒)', '乙', '**3（未定）** 丙', '**9（2s · 特写）**', '中景。'].join(
        '\n',
      ),
    )
    expect(outline.segments[0]!.shots.map((s) => [s.no, s.seconds, s.size, s.texts.visual])).toEqual([
      [1, 3.5, null, ['甲']],
      [2, 4, null, ['乙']],
      [3, null, null, ['丙']],
      [4, 2, '特写', ['中景。']],
    ])
  })

  it('二级标题下面有镜头，或以「字母 · 」开头才是格，其他标题是说明文字', () => {
    const { doc } = importMarkdown('## 守则\n不许变\n\n## B · 归家\n\n## 出门\n说明\n\n**1（2s）**\n甲')
    expect(doc.content!.map((node) => node.type)).toEqual([
      'heading',
      'paragraph',
      'segment',
      'segment',
      'paragraph',
      'shot',
    ])
  })

  it('句子里的「3（2s）后」不会被当成镜头', () => {
    expect(outlineOf('## A · 出门\n\n3（2s）后它停下来').shotCount).toBe(0)
  })

  it('缺少的画面、镜头、音效补成空段落，方便直接写', () => {
    const { doc } = importMarkdown('**1（2s）**\n音效：风声')
    expect(doc.content![0]!.content!.map((node) => node.attrs!.kind)).toEqual(['sound', 'visual', 'camera'])
  })

  it('没有一级标题时标题为空；规格行里的每格时长当默认值', () => {
    const imported = importMarkdown('每格 12s / 竖屏\n\n**1（2s）**\n甲')
    expect([imported.title, imported.defaultTarget]).toEqual([null, 12])
  })

  it('空白内容得到一个空段落', () => {
    expect(importMarkdown('').doc.content).toHaveLength(1)
  })

  it('代码块里的内容不当成标题和镜头', () => {
    const { doc } = importMarkdown('```\n## A · 假的\n**1（2s）**\n```\n\n正文')
    expect(doc.content!.map((node) => node.type)).toEqual(['codeBlock', 'paragraph'])
  })
})

describe('粘贴进已有的剧本', () => {
  const targets = (markdown: string, scriptDefault: number) =>
    importInto(markdown, scriptDefault)
      .filter((node) => node.type === 'segment')
      .map((node) => node.attrs!.targetSeconds)

  it('一级标题留成标题，不丢', () => {
    expect(importInto('# 出游\n\n正文', 15).map((node) => [node.type, node.content![0]!.text])).toEqual([
      ['heading', '出游'],
      ['paragraph', '正文'],
    ])
  })

  it('原文写明的每格时长记到格上；没写就跟着剧本的默认值', () => {
    const body = '## A · 出门\n\n**1（2s）**\n甲\n\n## B · 归家\n\n目标时长：15s\n\n**1（2s）**\n乙'
    expect(targets(body, 12)).toEqual([null, 15])
    expect(targets(`每格 12s\n\n${body}`, 12)).toEqual([null, 15])
    expect(targets(`每格 12s\n\n${body}`, 15)).toEqual([12, null])
  })
})
