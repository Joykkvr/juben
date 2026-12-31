import type { JSONContent } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { exportMarkdown, exportSegment, importMarkdown, scriptSchema } from '../src/index.ts'
import { docJSON, field, h, p, segment, shot, text } from './build.ts'
import { normalize, randomScript } from './random.ts'
import { story } from './story.ts'

const roundTrip = (doc: JSONContent, title = '剧本', defaultTarget = 15) =>
  importMarkdown(exportMarkdown({ title, defaultTarget, doc }))

describe('导出', () => {
  it('景别和认出来的不一样才写进标记，清空了写「无」', () => {
    const markdown = exportMarkdown({
      title: '剧本',
      defaultTarget: 15,
      doc: docJSON(
        shot({ seconds: 3, size: '中景' }, field('visual', '中景。')),
        shot({ seconds: 3, size: '特写' }, field('visual', '中景。')),
        shot({ size: null }, field('visual', '中景。')),
      ),
    })
    expect(markdown.match(/^\*\*.*$/gm)).toEqual(['**1（3.0s）**', '**2（3.0s · 特写）**', '**3（未定 · 无）**'])
  })

  it('每类文字前面写上列名，画面不写', () => {
    const kinds = ['visual', 'camera', 'angle', 'look', 'sound', 'dialogue', 'note']
    const doc = docJSON(shot({ seconds: 3 }, ...kinds.map((kind) => field(kind, '甲'))))
    expect(exportMarkdown({ title: '剧本', defaultTarget: 15, doc }).split('\n').slice(3, -1)).toEqual([
      '甲',
      '镜头：甲',
      '镜头角度：甲',
      '光影/滤镜/风格：甲',
      '音效：甲',
      '对白：甲',
      '备注：甲',
    ])
  })

  it('目标时长只在需要时写', () => {
    const doc = docJSON(segment('A · 出门'), segment('B · 归家', null, 12), segment('片尾'))
    const markdown = exportMarkdown({ title: '剧本', defaultTarget: 15, doc })
    expect(markdown.match(/^目标时长.*$/gm)).toEqual(['目标时长：12s', '目标时长：15s'])
    expect(importMarkdown(markdown).doc.content!.map((node) => node.attrs!.targetSeconds)).toEqual([null, 12, null])
  })

  it('默认目标时长和说明文字里写的不同时，写在剧本名下面', () => {
    const doc = docJSON(p('每格 15s / 竖屏'), segment('A · 出门'))
    expect(exportMarkdown({ title: '剧本', defaultTarget: 15, doc })).not.toContain('默认目标时长')
    const markdown = exportMarkdown({ title: '剧本', defaultTarget: 12, doc })
    expect(markdown.split('\n').slice(0, 3)).toEqual(['# 剧本', '', '默认目标时长：12s'])
    expect(importMarkdown(markdown).defaultTarget).toBe(12)
  })

  it('镜后面的说明文字不会并进画面', () => {
    const doc = docJSON(
      shot({ seconds: 3 }, field('visual', '甲')),
      p('夹在中间'),
      shot({ seconds: 3 }, field('visual', '乙')),
    )
    expect(roundTrip(doc).doc.content!.map((node) => node.type)).toEqual(['shot', 'paragraph', 'shot'])
  })

  it('只导出一格', () => {
    const doc = docJSON(segment('A · 出门', 'a'), shot({ seconds: 3 }, field('visual', '甲')), segment('B · 归家', 'b'))
    expect(exportSegment(doc, 'a', 15)).toBe('## A · 出门\n\n**1（3.0s）**\n甲\n')
    expect(exportSegment(doc, '没有这个编号', 15)).toBe('')
  })
})

describe('往返', () => {
  it.each([1, 2, 3])('第 %i 份六格剧本：导出和原稿逐字一致（连续空行算一行）', (no) => {
    const source = story(no)
    const { title, defaultTarget, doc } = importMarkdown(source)
    const exported = exportMarkdown({ title: title!, defaultTarget, doc })
    const squeeze = (value: string) => value.replace(/\n{3,}/g, '\n\n').trim()
    expect(squeeze(exported)).toBe(squeeze(source))
  })

  it.each<[string, JSONContent]>([
    ['画面以「镜头：」开头', shot({}, field('visual', '镜头：这是画面'))],
    ['画面以「光影：」开头', shot({}, field('visual', '光影：这是画面'))],
    ['画面以列名开头', shot({}, field('visual', '光影/滤镜/风格：这是画面'))],
    ['画面像镜头标记', shot({}, field('visual', '1（2s）'))],
    ['画面像标题和分隔线', shot({}, field('visual', '# 甲'), field('visual', '---'))],
    ['画面里有星号和反斜杠', shot({}, field('visual', '3*4*5 和 a\\*b 和 **'))],
    ['加粗斜体嵌套', shot({}, field('visual', [text('甲'), text('乙', 'bold'), text('丙', 'bold', 'italic')]))],
    ['说明像列表', p('1. 不是列表')],
    ['说明像标题', p('# 不是标题')],
    ['说明像镜头标记', p('3（2s）')],
    ['说明像目标时长', p('目标时长：12s')],
    ['说明里有网页标签', p('a < b，<div>块</div>，{name}')],
    ['说明里有图片', p('![图](https://example.com/a.png)')],
    ['会被误认成格的标题', h(3, '小结')],
  ])('%s', (_name, block) => {
    const doc = docJSON(segment('A · 出门'), block, shot({ seconds: 2 }, field('visual', '乙')))
    expect(normalize(roundTrip(doc).doc)).toEqual(normalize(doc))
  })

  it('随机生成 3000 份剧本，导出再导入都不变', () => {
    for (let seed = 1; seed <= 3000; seed += 1) {
      const { title, defaultTarget, doc } = randomScript(seed)
      const back = roundTrip(doc, title, defaultTarget)
      scriptSchema.nodeFromJSON(back.doc).check()
      expect([seed, back.title, back.defaultTarget, normalize(back.doc, defaultTarget)]).toEqual([
        seed,
        title,
        defaultTarget,
        normalize(doc, defaultTarget),
      ])
    }
  })
})
