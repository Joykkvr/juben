const { rmSync } = require('node:fs')
const { join } = require('node:path')

/** 删掉 Electron 自带的示例应用。它能用启动参数打开任意代码。 */
exports.default = ({ appOutDir, packager, electronPlatformName }) => {
  const isMac = electronPlatformName === 'darwin'
  const resources = isMac ? `${packager.appInfo.productFilename}.app/Contents/Resources` : 'resources'
  rmSync(join(appOutDir, resources, 'default_app.asar'), { force: true })
  return Promise.resolve()
}
