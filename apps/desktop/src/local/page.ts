import type { BackupPlace, LocalBridge, Screen } from './bridge.ts'

const { local } = window as unknown as { local: LocalBridge }

const find = <E extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<E>(selector)!
const field = (selector: string) => find<HTMLInputElement | HTMLSelectElement>(selector)
const valueOf = (selector: string) => field(selector).value
const say = (selector: string, text: string) => (find(selector).textContent = text)

/** 外壳叫显示的画面。「返回」就回到这里。 */
let base = ''
let shown = ''
function go(name: string): void {
  if (shown === name) return
  shown = name
  for (const section of document.querySelectorAll<HTMLElement>('[data-screen]')) {
    section.hidden = section.dataset.screen !== name
    for (const error of section.querySelectorAll('.error')) error.textContent = ''
  }
  find(`[data-screen=${name}]`).querySelector<HTMLElement>('input:not([readonly])')?.focus()
}

function showPlace({ directory, hasData }: { directory: string; hasData: boolean }): void {
  field('#directory').value = directory
  find('#has-data').hidden = !hasData
}

const TIME = { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' } as const
const time = new Intl.DateTimeFormat('zh-CN', { ...TIME, hourCycle: 'h23' })

function showBackups(place: BackupPlace | null): void {
  field('#backups').value = place?.directory ?? ''
  const options = (place?.backups ?? []).map(
    ({ name, at, teamName, scripts }) =>
      new Option(`${time.format(new Date(at))} · ${scripts} 份剧本 · ${teamName}`, name),
  )
  find('#backup').replaceChildren(...options)
  field('#backup').disabled = options.length === 0
}

const ACTIONS: Record<string, () => Promise<unknown>> = {
  becomeHost: () => local.becomeHost(valueOf('#directory')),
  async pickPlace() {
    const place = await local.pickPlace()
    if (place) showPlace(place)
  },
  join: () => local.join(valueOf('#invite')),
  async openRestore() {
    const { from, to } = await local.suggestRestore()
    showBackups(from)
    field('#restore-to').value = to
    go('restore')
  },
  async pickBackups() {
    const place = await local.pickBackups()
    if (place) showBackups(place)
  },
  async pickFreePlace() {
    const directory = await local.pickFreePlace()
    if (directory) field('#restore-to').value = directory
  },
  async restore() {
    const choice = { from: valueOf('#backups'), name: valueOf('#backup'), to: valueOf('#restore-to') }
    if (!choice.name) throw new Error('请先选备份在哪里。')
    const report = (done: number) => say('#restoring', `正在恢复… ${Math.floor(done * 100)}%`)
    report(0)
    await local.restore(choice, report).finally(() => say('#restoring', ''))
  },
  moveTo: () => local.moveTo(valueOf('#address')),
  retry: () => local.retry(),
  chooseAgain: () => local.chooseAgain(),
  openLog: () => local.openLog(),
}

/** 做的时候按钮都不能再点。做不成就把原因写在表单里。 */
async function act(element: HTMLElement): Promise<void> {
  const error = element.closest('form')?.querySelector('.error')
  const buttons = [...document.querySelectorAll('button')]
  if (error) error.textContent = ''
  for (const button of buttons) button.disabled = true
  try {
    await ACTIONS[element.dataset.do!]!()
  } catch (reason) {
    if (error) error.textContent = (reason as Error).message
  } finally {
    for (const button of buttons) button.disabled = false
  }
}

document.addEventListener('submit', (event) => {
  event.preventDefault()
  void act(event.target as HTMLElement)
})
document.addEventListener('click', ({ target }) => {
  const button = (target as HTMLElement).closest('button')
  if (!button) return
  if ('back' in button.dataset) go(base)
  if (button.dataset.go) go(button.dataset.go)
  if (button.dataset.do) void act(button)
})

find('#local-network').hidden = !local.isMac
local.onScreen((screen: Screen) => {
  if (screen.t === 'choose') showPlace(screen.place)
  if (screen.t === 'wait') say('#wait-text', screen.text)
  if (screen.t === 'failed') {
    say('#failed-reason', screen.reason)
    // 数据坏了，再试多少次也一样。
    find('#retry').hidden = screen.isDamaged
    find('#restore-damaged').hidden = !screen.isDamaged
  }
  if (screen.t === 'unreachable') {
    say('#unreachable-reason', `${screen.reason}连上以后会自动打开。`)
    say('#unreachable-url', `主机的地址：${screen.url}`)
  }
  base = screen.t
  go(base)
})
