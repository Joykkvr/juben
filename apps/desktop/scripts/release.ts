/**
 * 把打好的一版发布到 GitHub。大家的 Plume 半小时内就会看到它：
 *
 *   node apps/desktop/scripts/release.ts --check   只核对，不发布
 *   node apps/desktop/scripts/release.ts
 *
 * 版本号是根目录 package.json 里的，改了什么从 CHANGELOG.md 里取。
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createPublicKey } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { packageName, RELEASE_FILE, RELEASES_URL } from '@juben/shell'
import type { Release } from '@juben/shell'
import { checkPackage } from '@juben/shell/upgrade'
import { rootVersion } from './bundle.ts'
import { INSTALLERS, installersOf } from './installers.ts'
import { basesOf, digestOf, makePatch } from './patches.ts'
import type { Patch } from './patches.ts'

const ROOT = join(import.meta.dirname, '../../..')
/** 少了哪一种，用那种电脑的人就更新不了。 */
const TARGETS = ['darwin-arm64', 'win32-x64']

/** 更新说明里这一版的那几条，更新之前给管理员看。 */
export function notesOf(version: string, changelog: string): string[] {
  const section = changelog.split(/^## /m).find((one) => one.startsWith(`${version}（`))
  if (!section) throw new Error(`CHANGELOG.md 里还没有写 ${version} 改了什么`)
  const lines = section.split('\n').slice(1)
  return lines.map((line) => line.replace(/^- /, '').replaceAll('**', '').trim()).filter(Boolean)
}

if (import.meta.main) {
  const run = (command: string, ...args: string[]) =>
    execFileSync(command, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()
  const version = rootVersion()
  const file = join(INSTALLERS, packageName(version))

  // 和主机用同一套办法核对，免得发出去以后主机不收。
  const { version: packed, installers } = await checkPackage(
    file,
    createPublicKey(readFileSync(join(ROOT, 'apps/server/upgrade-key.pem'))),
  )
  assert.equal(packed, version, '更新包不是这一版的')
  assert.deepEqual(installers.map(({ target }) => target).toSorted(), TARGETS, 'Mac 和 Windows 的安装包要都在')

  const megabytes = (size: number) => `${(size / 1e6).toFixed(0)} MB`
  const [, owner, name] = new URL(RELEASES_URL).pathname.split('/')
  const repo = ['--repo', `${owner}/${name}`]
  const patches: Patch[] = []
  for (const from of basesOf(version, readdirSync(INSTALLERS))) {
    // 大家的主机上放着的是发布出去的那一份，不一样就拼不出来。
    const { assets } = JSON.parse(run('gh', 'release', 'view', `v${from}`, ...repo, '--json', 'assets')) as {
      assets: { name: string; digest: string }[]
    }
    const published = assets.find((one) => one.name === packageName(from))?.digest
    const here = `sha256:${digestOf(join(INSTALLERS, packageName(from)))}`
    assert.equal(here, published, `dist/installers 里的 ${from} 和发布出去的不一样`)
    const patch = await makePatch(INSTALLERS, version, from)
    if (patch) patches.push(patch)
    console.log(`从 ${from} 更新：${patch ? `只下 ${megabytes(patch.size)}` : '变化太多，下整个'}`)
  }

  const about: Release = {
    version,
    notes: notesOf(version, readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')),
    size: statSync(file).size,
    patches: patches.map(({ from, size }) => ({ from, size })),
  }
  const news = join(INSTALLERS, RELEASE_FILE)
  writeFileSync(news, JSON.stringify(about, null, 2))

  const commit = run('git', 'rev-parse', 'HEAD')
  assert.equal(run('git', 'status', '--porcelain'), '', '还有没提交的改动')
  assert.notEqual(run('git', 'branch', '-r', '--contains', commit), '', '代码还没有传到 GitHub')
  console.log(`Plume ${version}，${megabytes(about.size)}\n${about.notes.map((one) => `· ${one}`).join('\n')}`)

  if (!process.argv.includes('--check')) {
    const texts = ['--title', `Plume ${version}`, '--notes', about.notes.map((one) => `- ${one}`).join('\n')]
    // gh 会先存成草稿，文件都传完了才公开，所以不会有人下到一半的。
    const files = [news, file, ...[...patches, ...installersOf(version)].map((one) => one.file)]
    console.log(run('gh', 'release', 'create', `v${version}`, ...repo, '--target', commit, ...texts, ...files))
  }
}
