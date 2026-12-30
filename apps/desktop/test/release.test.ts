import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { notesOf } from '../scripts/release.ts'

const CHANGELOG = `# 更新说明

## 0.5.0（2026-12-30）

- **一键更新**：点一下就好。
- 改好了几处小毛病。

第一次打开时会先存一份副本。

## 0.4.0（2026-12-30）

- 上一版的。
`

it('更新说明只取这一版的，一条一行，去掉加粗的记号', () => {
  expect(notesOf('0.5.0', CHANGELOG)).toEqual([
    '一键更新：点一下就好。',
    '改好了几处小毛病。',
    '第一次打开时会先存一份副本。',
  ])
  expect(notesOf('0.4.0', CHANGELOG)).toEqual(['上一版的。'])
})

it('没有写更新说明就不能发布；现在这一版已经写了', () => {
  expect(() => notesOf('0.6.0', CHANGELOG)).toThrow('还没有写 0.6.0 改了什么')
  const root = join(import.meta.dirname, '../../..')
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }
  expect(notesOf(version, readFileSync(join(root, 'CHANGELOG.md'), 'utf8')).length).toBeGreaterThan(0)
})
