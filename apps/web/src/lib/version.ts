const RELOADED = 'juben:reloaded-for'

/** 主机换了版本，这个页面该刷新了。同一个版本只自动刷新一次，免得主机给的页面不对时无限刷新。 */
export const isOutdated = (hostVersion: string): boolean =>
  hostVersion !== __APP_VERSION__ && sessionStorage.getItem(RELOADED) !== hostVersion

export function reloadFor(hostVersion: string): void {
  sessionStorage.setItem(RELOADED, hostVersion)
  location.reload()
}

/** 开着弹窗、评论写到一半、秒数还没填完，这时候不能自己刷新页面。 */
export const isHalfDone = (): boolean =>
  document.querySelector('[role=dialog], textarea:focus, textarea:not(:placeholder-shown), .seconds-input:focus') !==
  null
