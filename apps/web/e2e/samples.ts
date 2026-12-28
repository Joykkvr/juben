import { readFile } from 'node:fs/promises'

/** 三份六格剧本，只有格式是真的，说明见 packages/script/test/story.ts。 */
export const fixture = (no: 1 | 2 | 3): Promise<string> =>
  readFile(new URL(`../../../packages/script/test/fixtures/${no}.md`, import.meta.url), 'utf8')

/** 几镜的小剧本，画面分别是「甲」「乙」「丙」……，每镜 3 秒。 */
export const small = (...groups: string[]): string =>
  groups
    .map((names, i) => {
      const shots = [...names].map((name, no) => `**${no + 1}（3s）**\n${name}\n镜头：固定\n音效：安静`)
      return `## ${'ABCDEF'[i]} · 第${i + 1}格\n\n${shots.join('\n\n')}`
    })
    .join('\n\n---\n\n')
