import type { LocalBridge, Screen } from './bridge.ts'

const { local } = window as unknown as { local: LocalBridge }

const find = <E extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<E>(selector)!
const valueOf = (selector: string) => find<HTMLInputElement>(selector).value
const say = (selector: string, text: string) => (find(selector).textContent = text)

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
  find<HTMLInputElement>('#directory').value = directory
  find('#has-data').hidden = !hasData
}

const ACTIONS: Record<string, () => Promise<unknown>> = {
  becomeHost: () => local.becomeHost(valueOf('#directory')),
  async pickPlace() {
    const place = await local.pickPlace()
    if (place) showPlace(place)
  },
  join: () => local.join(valueOf('#invite')),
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
  if (button?.dataset.go) go(button.dataset.go)
  if (button?.dataset.do) void act(button)
})

find('#local-network').hidden = !local.isMac
local.onScreen((screen: Screen) => {
  if (screen.t === 'choose') showPlace(screen.place)
  if (screen.t === 'wait') say('#wait-text', screen.text)
  if (screen.t === 'failed') say('#failed-reason', screen.reason)
  if (screen.t === 'unreachable') {
    say('#unreachable-reason', `${screen.reason}连上以后会自动打开。`)
    say('#unreachable-url', `主机的地址：${screen.url}`)
  }
  go(screen.t)
})
