/**
 * 把任务文件里某一步的代码写进项目，省得照抄。在仓库根目录运行：
 *   node docs/superpowers/plans/2026-12-28-write-together/take.mjs <任务> <步骤>
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const [task = '', step = ''] = process.argv.slice(2)
const text = readFileSync(new URL(`task-${task.padStart(2, '0')}.md`, import.meta.url), 'utf8')
// 分开后是：开头、步骤号、步骤内容、步骤号、步骤内容……
const parts = text.split(/^- \[[ x]\] \*\*Step (\d+): /m)
const at = parts.indexOf(step, 1)
if (at === -1) throw new Error(`第 ${task} 个任务没有第 ${step} 步`)

const blocks = [...parts[at + 1].matchAll(/^(新建|修改) `([^`\n]+)`：\n\n(`{3,})\w*\n(.*?)^\3$/gms)]
if (blocks.length === 0) console.log('这一步没有要写的代码')
for (const [, action, path, , code] of blocks) {
  if (action === '修改') {
    execFileSync('git', ['apply', '-'], { input: code, stdio: ['pipe', 'inherit', 'inherit'] })
  } else {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, code)
  }
  console.log(`${action} ${path}`)
}
