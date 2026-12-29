import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { databaseFile, infoFile } from '@juben/shell/backup'
import { backupPlaceIn, freePlace, makeWritable, placeIn, problemWith, problemWithBackup } from '../src/place.ts'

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

it('备份可以放在外接硬盘和 NAS 上，不能放在会传到网上的文件夹', () => {
  expect(problemWithBackup(join(root, '坚果云', '备份'))).toContain('传出公司')
  expect(problemWithBackup(join(root, '备份'))).toBeNull()
  if (process.platform === 'darwin') {
    expect(problemWithBackup('/Volumes/公司资料/Plume 备份')).toBeNull()
    expect(problemWithBackup(join(homedir(), 'Documents/备份'))).toContain('文稿')
  }
  if (process.platform === 'win32') expect(problemWithBackup('\\\\nas\\公共\\Plume 备份')).toBeNull()
})

it('备份放在单独的文件夹里；选中的已经是放备份的地方就直接用', async () => {
  const ours = join(root, 'Plume 备份')
  expect(await backupPlaceIn(root)).toBe(ours)
  expect(await backupPlaceIn(ours)).toBe(ours)
  const info = { at: '2026-12-29T19:00:00.000Z', sha256: '' }
  writeFileSync(join(root, infoFile('昨天')), JSON.stringify(info))
  writeFileSync(join(root, databaseFile('昨天')), '')
  expect(await backupPlaceIn(root)).toBe(root)
})

it('恢复到空文件夹；已经有剧本时在旁边另建一个', () => {
  const place = join(root, 'plume')
  expect(freePlace(place)).toBe(place)
  // 上次恢复到一半留下的，还可以再用。
  mkdirSync(join(place, '.restoring'), { recursive: true })
  expect(freePlace(place)).toBe(place)
  writeFileSync(join(place, 'plume.db'), '')
  expect(freePlace(place)).toBe(`${place} 2`)
  mkdirSync(`${place} 2`)
  writeFileSync(join(`${place} 2`, 'plume.db'), '')
  expect(freePlace(place)).toBe(`${place} 3`)
  // 选中的文件夹里有别的东西，在里面另建。
  expect(freePlace(root)).toBe(`${place} 3`)
})

it('建好文件夹，试写的东西不留下；写不进去时说清楚', () => {
  makeWritable(join(root, 'a/b'))
  expect(readdirSync(join(root, 'a/b'))).toEqual([])
  writeFileSync(join(root, '文件'), '')
  expect(() => makeWritable(join(root, '文件/b'))).toThrow('写不进去')
})
