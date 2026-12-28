import type { JSONContent } from '@tiptap/core'
import { expect, it } from 'vitest'
import { importMarkdown, scriptSchema } from '../src/index.ts'
import { random } from './random.ts'

// 各种开头、残缺和混用的写法。T 会换成不重复的字，用来核对有没有丢。
const LINES = [
  ...['T', '  T  ', '　　T', '\tT', '    T', 'T\\', '\\T', '\\', '', '', '', ''],
  ...['# T', '## T', '## A · T', '### T', '####### T', '#T', '===', '---', '***', '_ _ _', '------ T'],
  ...['**1（2s）** T', '2（3.5s）', '**3（未定）**', '镜头：T', '音效：T', '对白：T', '备注：T'],
  ...['目标时长：T', '目标时长：12s', '默认目标时长：9s', '每格 8s T'],
  ...[
    '- T',
    '  - T',
    '    T',
    '- - T',
    '- # T',
    '- ---',
    '- ```',
    '* ',
    '+ T',
    '1. T',
    '0. T',
    '1) T',
    '- [ ] T',
    '- [x] T',
  ],
  ...['> T', '> > T', '>', '> - T', '```', '~~~', '```js T', '- > T'],
  ...['| T | T |', '| --- | --- |', '| T | | T |', '| T |', '| | |', 'T | T', '--- | ---', '| T', '| T \\| T | T |'],
  ...['<div>T', '</div>', '<!-- T', '-->', '<pre>T', '<script>T', '<b>T</b>', '&nbsp;T', '<T>'],
  ...[
    '[T](http://a.cn/T)',
    '[`T`](http://a.cn/T)',
    '![T](T.png)',
    '[T]: http://T',
    '[^T]: T',
    '**T',
    '~~T~~',
    '`T`',
    '``T',
  ],
]

/** 文档里所有看得见的字，加上链接地址、代码语言这些属性。 */
const everything = (node: JSONContent): string =>
  [
    node.text,
    JSON.stringify([node.attrs, node.marks?.map((mark) => mark.attrs)]),
    ...(node.content ?? []).map(everything),
  ].join('\n')

it('随便写的 6000 份 Markdown，导入后结构都合规则，一个字都不丢', () => {
  for (let seed = 1; seed <= 6000; seed += 1) {
    const next = random(seed)
    let count = 0
    const lines = Array.from({ length: 1 + Math.floor(next() * 7) }, () =>
      LINES[Math.floor(next() * LINES.length)]!.replace(/T/g, () => `字${(count += 1)}尾`),
    )
    const markdown = lines.join('\n')
    const { title, doc } = importMarkdown(markdown)
    // 不合规则的内容转成协作数据时会被整块删掉。
    expect(() => scriptSchema.nodeFromJSON(doc).check(), markdown).not.toThrow()
    const kept = `${title ?? ''}\n${everything(doc)}`
    const lost = Array.from({ length: count }, (_, i) => `字${i + 1}尾`).filter((word) => !kept.includes(word))
    expect(lost, `${seed}\n${markdown}`).toEqual([])
  }
})
