import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import type { Host } from './host.ts'

export const editorOf = (page: Page): Locator => page.locator('.script-editor')
/** 剧本自己的一栏，在导航栏下面：剧本名、三个视图、评论、导出、批准。 */
export const scriptBar = (page: Page): Locator => page.getByRole('region', { name: '剧本', exact: true })

type View = 'script' | 'table' | 'board'

/** base 是网线的地址，不填就直接连主机。 */
export async function openScript(page: Page, id: string, view: View = 'script', base = ''): Promise<void> {
  await page.goto(`${base}/scripts/${id}?view=${view}`)
  await page.locator('.script-editor[contenteditable=true]').waitFor({ state: 'attached' })
}

/** 建一份剧本，管理员和「小林」一起打开。 */
export async function openTogether(host: Host, markdown: string, view: View = 'script'): Promise<[Page, Page]> {
  const id = await host.script(markdown)
  const people = [await host.owner(), await host.member('小林')]
  await Promise.all(people.map(({ page }) => openScript(page, id, view)))
  return [people[0]!.page, people[1]!.page]
}

/** 第几镜，从 1 数起，按整份剧本的顺序。 */
export const shotAt = (page: Page, no: number): Locator => page.locator('.shot').nth(no - 1)
export const cell = (page: Page, no: number, kind = 'visual'): Locator =>
  shotAt(page, no).locator(`p[data-kind=${kind}]`).first()

/** 粘贴纯文字。 */
export const pasteText = (page: Page, text: string): Promise<void> =>
  page.evaluate((plain) => {
    const data = new DataTransfer()
    data.setData('text/plain', plain)
    const target = document.querySelector('.script-editor')!
    target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, text)

/** 正文里的文字，不算别人光标上的名字。 */
export const textOf = (target: Locator): Promise<string> =>
  target.evaluate((element) => {
    const copy = element.cloneNode(true) as Element
    for (const caret of copy.querySelectorAll('.collaboration-carets__caret')) caret.remove()
    return (copy.textContent ?? '').replaceAll('\u2060', '')
  })

/** 等两个窗口的正文变得一样。 */
export const same = (a: Page, b: Page): Promise<void> =>
  expect.poll(async () => (await textOf(editorOf(a))) === (await textOf(editorOf(b)))).toBe(true)

/** 每一镜的画面文字，按顺序。 */
export const visuals = async (page: Page): Promise<string[]> =>
  Promise.all((await page.locator('.shot').all()).map((shot) => textOf(shot.locator('p[data-kind=visual]').first())))

/** 把光标放到一段文字的开头或末尾。 */
export async function caret(target: Locator, edge: 'start' | 'end' = 'end'): Promise<void> {
  const place = () =>
    target.evaluate(async (element, toStart) => {
      const settle = () => new Promise((done) => setTimeout(done, 50))
      // 编辑器刚拿到焦点时，会把自己记着的光标位置放回来。等它放完再改，不然刚放好的光标又跳走。
      const editor = element.closest<HTMLElement>('.script-editor')!
      if (document.activeElement !== editor) {
        editor.focus()
        await settle()
      }
      const range = document.createRange()
      range.selectNodeContents(element)
      range.collapse(toStart)
      const selection = getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
      // 编辑器要等浏览器通知选区变了。
      await settle()
      return element.contains(selection.anchorNode)
    }, edge === 'start')
  // 还没等到通知，别人的改动先到了，编辑器会把光标放回旧位置，那就再放一次。
  while (!(await place())) continue
}

/** 模拟中文输入法：先出现拼音，选字后变成汉字。 */
export async function inputMethod(page: Page) {
  const session = await page.context().newCDPSession(page)
  return {
    spell: (text: string) =>
      session.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length }),
    choose: (text: string) => session.send('Input.insertText', { text }),
  }
}

/** 点这一镜右边「更多操作」里的一项。 */
export async function chooseOn(page: Page, no: number, item: string): Promise<void> {
  await shotAt(page, no).hover()
  await shotAt(page, no).getByTitle('更多操作').click()
  await page.getByRole('menuitem', { name: item, exact: true }).click()
}

/** 拖动第 from 镜的把手，放到第 to 镜的上边沿。 */
export async function dragShot(page: Page, from: number, to: number): Promise<void> {
  const grip = (await shotAt(page, from).locator('.shot-grip').boundingBox())!
  await page.mouse.move(grip.x + 5, grip.y + 5)
  await page.mouse.down()
  const target = (await shotAt(page, to).boundingBox())!
  await page.mouse.move(target.x + 60, target.y - 20, { steps: 4 })
  await page.mouse.move(target.x + 60, target.y + 2, { steps: 4 })
  await page.locator('.drop-line').waitFor()
  // 落点按屏幕刷新的节奏计算，等它算到最新的位置。
  await page.waitForTimeout(50)
  await page.mouse.up()
}
