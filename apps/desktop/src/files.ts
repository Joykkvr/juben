import { join } from 'node:path'
import { app } from 'electron'

// 打包以后，外壳的代码、图标和自带页面都在同一个文件夹里，见 scripts/bundle.ts。
const here = import.meta.dirname
export const PRELOAD = join(here, 'preload.cjs')
export const LOCAL_PAGE = join(here, 'local/index.html')
export const ICONS = join(here, 'icons')

/** 主机在单独的进程里跑，带着自己的页面、迁移文件和数据库组件，所以整个放在应用的外壳代码之外。 */
const HOST = app.isPackaged ? join(process.resourcesPath, 'host') : join(here, '../host')
export const HOST_ENTRY = join(HOST, 'apps/server/src/main.mjs')
export const UPGRADE_KEY = join(HOST, 'apps/server/upgrade-key.pem')
