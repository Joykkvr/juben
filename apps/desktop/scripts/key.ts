import { createPrivateKey, generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * 签更新包的私钥。它不进仓库，也不传到 GitHub，只在打更新包的电脑上有，要另外备份一份。
 * 丢了就要换一对钥匙，每台电脑都得手动装一次带新公钥的应用。
 */
const PRIVATE_KEY = process.env.PLUME_UPGRADE_KEY ?? join(homedir(), '.config', 'plume', 'upgrade-key.pem')

export function readPrivateKey() {
  if (!existsSync(PRIVATE_KEY)) throw new Error(`没有找到签更新包的私钥：${PRIVATE_KEY}`)
  return createPrivateKey(readFileSync(PRIVATE_KEY))
}

/** 直接运行：生成一对钥匙。公钥默认放进主机的代码里，跟着应用一起发出去。 */
if (import.meta.main) {
  const publicFile = process.argv[2] ?? join(import.meta.dirname, '../../server/upgrade-key.pem')
  if (existsSync(PRIVATE_KEY)) throw new Error(`已经有私钥了，不会覆盖它：${PRIVATE_KEY}`)
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  mkdirSync(dirname(PRIVATE_KEY), { recursive: true, mode: 0o700 })
  writeFileSync(PRIVATE_KEY, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
  writeFileSync(publicFile, publicKey.export({ type: 'spki', format: 'pem' }))
  console.log(`私钥：${PRIVATE_KEY}\n公钥：${publicFile}`)
}
