import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { makeWritable, placeIn, problemWith } from '../src/place.ts'

let root: string
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'plume-place-')))
})
afterEach(() => rmSync(root, { recursive: true }))

it('会自动同步的文件夹不能放数据，换个名字指过去也不行', () => {
  for (const name of [
    'OneDrive - 公司',
    'Dropbox',
    'Google Drive',
    'iCloud Drive',
    '坚果云',
    'WPS云盘',
    'BaiduSyncdisk',
  ]) {
    expect(problemWith(join(root, name, '剧本'))).toContain('自动同步')
  }
  mkdirSync(join(root, 'Dropbox'))
  symlinkSync(join(root, 'Dropbox'), join(root, '看不出来'), 'junction')
  expect(problemWith(join(root, '看不出来', '剧本'))).toContain('自动同步')
  expect(problemWith(join(root, '剧本'))).toBeNull()
})

it.runIf(process.platform === 'darwin')('Mac 上不能放在外接硬盘，也不能放在要单独问权限的文件夹', () => {
  expect(problemWith('/Volumes/U盘/剧本')).toContain('自己的硬盘')
  expect(problemWith(join(homedir(), 'Library/Mobile Documents/com~apple~CloudDocs/剧本'))).toContain('自动同步')
  expect(problemWith(join(homedir(), 'Desktop/剧本'))).toContain('桌面')
  expect(problemWith(join(homedir(), 'plume'))).toBeNull()
})

it.runIf(process.platform === 'win32')('Windows 上不能放在网络盘', () => {
  expect(problemWith('\\\\nas\\公共\\剧本')).toContain('在网络上')
  expect(problemWith(join(homedir(), 'plume'))).toBeNull()
})

it('空文件夹直接用；有别的东西就在里面另建一个；已经有剧本就接着用', () => {
  expect(placeIn(join(root, '还没有'))).toEqual({ directory: join(root, '还没有'), hasData: false })
  writeFileSync(join(root, '.DS_Store'), '')
  expect(placeIn(root)).toEqual({ directory: root, hasData: false })
  writeFileSync(join(root, '合同.docx'), '')
  expect(placeIn(root)).toEqual({ directory: join(root, 'plume'), hasData: false })
  mkdirSync(join(root, 'plume'))
  writeFileSync(join(root, 'plume/plume.db'), '')
  expect(placeIn(root)).toEqual({ directory: join(root, 'plume'), hasData: true })
  expect(placeIn(join(root, 'plume'))).toEqual({ directory: join(root, 'plume'), hasData: true })
})

it('建好文件夹，试写的东西不留下；写不进去时说清楚', () => {
  makeWritable(join(root, 'a/b'))
  expect(readdirSync(join(root, 'a/b'))).toEqual([])
  writeFileSync(join(root, '文件'), '')
  expect(() => makeWritable(join(root, '文件/b'))).toThrow('写不进去')
})
