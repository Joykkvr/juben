import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const INSTALLERS = join(import.meta.dirname, '../dist/installers')

/** 每个安装包旁边都有一份说明，做升级包时要用。 */
export const describe = (installer: string) => `${installer}.json`

/** 这一版已经打好的安装包，各种电脑的都算。 */
export const installersOf = (version: string) =>
  globSync(describe(`Plume-${version}-*`), { cwd: INSTALLERS }).map((name) => {
    const about = JSON.parse(readFileSync(join(INSTALLERS, name), 'utf8')) as { target: string; shell: string }
    return { target: about.target, shell: about.shell, file: join(INSTALLERS, name.slice(0, -'.json'.length)) }
  })
