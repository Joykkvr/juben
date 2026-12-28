import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * 第几份六格剧本，从 1 数。真实剧本不能离开公司，所以仓库里放的是样本：
 * 格、镜、时长、景别、标点和每段的长度都是真的，其余的字换成了无关的字。
 * 设了 JUBEN_SCRIPTS，就改用那个文件夹里的真实剧本，按文件名排序。
 */
export function story(no: number): string {
  const folder = process.env.JUBEN_SCRIPTS
  if (!folder) return readFileSync(new URL(`./fixtures/${no}.md`, import.meta.url), 'utf8')
  const names = readdirSync(folder).filter((name) => name.endsWith('-纯剧本.md'))
  return readFileSync(join(folder, names.sort()[no - 1]!), 'utf8')
}
