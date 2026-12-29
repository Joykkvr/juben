import { join } from 'node:path'
import { Menu, Tray } from 'electron'
import type { ContextMenuParams, MenuItemConstructorOptions, WebContents } from 'electron'
import { ICONS } from './files.ts'

const isMac = process.platform === 'darwin'

/** Windows 上不显示菜单栏，但里面的快捷键照样能用。 */
export function applicationMenu(quit: () => void): Menu {
  const plume: MenuItemConstructorOptions = {
    label: 'Plume',
    submenu: [
      { role: 'about', label: '关于 Plume' },
      { type: 'separator' },
      { role: 'hide', label: '隐藏 Plume' },
      { role: 'hideOthers', label: '隐藏其他' },
      { role: 'unhide', label: '全部显示' },
      { type: 'separator' },
      { label: '退出 Plume', accelerator: 'Cmd+Q', click: quit },
    ],
  }
  return Menu.buildFromTemplate([
    ...(isMac ? [plume] : []),
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '拷贝' },
        { role: 'paste', label: '粘贴' },
        { role: 'pasteAndMatchStyle', label: '粘贴为纯文字' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '显示',
      submenu: [
        { role: 'reload', label: '刷新' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
        // 不放在菜单里给人点，但快捷键能用，方便远程帮忙看问题。
        { role: 'toggleDevTools', visible: false },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'close', label: '关闭窗口' },
      ],
    },
  ])
}

/** 右键菜单。Electron 自己没有。 */
export function showContextMenu(contents: WebContents, params: ContextMenuParams): void {
  const { isEditable, selectionText, editFlags, mediaType, x, y } = params
  const items: MenuItemConstructorOptions[] = isEditable
    ? [
        { role: 'cut', label: '剪切', enabled: editFlags.canCut },
        { role: 'copy', label: '拷贝', enabled: editFlags.canCopy },
        { role: 'paste', label: '粘贴', enabled: editFlags.canPaste },
        { role: 'pasteAndMatchStyle', label: '粘贴为纯文字', enabled: editFlags.canPaste },
        { type: 'separator' },
        { role: 'selectAll', label: '全选' },
      ]
    : selectionText.trim()
      ? [{ role: 'copy', label: '拷贝' }]
      : []
  if (mediaType === 'image') items.push({ label: '拷贝图片', click: () => contents.copyImageAt(x, y) })
  if (items.length > 0) Menu.buildFromTemplate(items).popup()
}

interface TrayActions {
  open: () => void
  quit: () => void
  isOpenAtLogin: () => boolean
  setOpenAtLogin: (isOn: boolean) => void
}

/** 主机关了窗口还在运行，靠这个图标打开和退出。 */
export function createTray({ open, quit, isOpenAtLogin, setOpenAtLogin }: TrayActions): Tray {
  const tray = new Tray(join(ICONS, isMac ? 'trayTemplate.png' : 'app.ico'))
  tray.setToolTip('Plume 主机正在运行')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开 Plume', click: open },
      {
        label: '登录电脑时自动打开',
        type: 'checkbox',
        checked: isOpenAtLogin(),
        click: ({ checked }) => setOpenAtLogin(checked),
      },
      { type: 'separator' },
      { label: '退出', click: quit },
    ]),
  )
  // Mac 上点图标会出菜单，Windows 上习惯是直接打开。
  if (!isMac) tray.on('click', open)
  return tray
}
