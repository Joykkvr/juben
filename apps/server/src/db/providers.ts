import { presetOf } from '@juben/contract'
import type { ProviderModel } from '@juben/contract'
import { newId } from '@juben/script'
import type Database from 'better-sqlite3'

/**
 * 0.4 只能填一家文字 AI 接口，地址和模型记在设置里。升级时变成第一家供应商。
 * 模型那一项留着，它就是先选好的模型。密钥不在数据库里，主机打开以后再记到这一家名下。
 */
export function moveFirstProvider(db: Database.Database): void {
  const read = db.prepare<[string], string>('SELECT value FROM settings WHERE key = ?').pluck()
  const [url, model] = [read.get('ai_url'), read.get('ai_model')]
  if (url && model) {
    const models: ProviderModel[] = [{ id: model, name: '', input: null, output: null }]
    db.prepare('INSERT INTO providers (id, name, url, models, is_on, created_at) VALUES (?, ?, ?, ?, 1, ?)').run(
      newId(),
      presetOf(url)?.name ?? new URL(url).hostname,
      url,
      JSON.stringify(models),
      // 和 Prisma 存的写法一样，不然排不了先后。
      new Date().toISOString().replace('Z', '+00:00'),
    )
  }
  db.prepare("DELETE FROM settings WHERE key = 'ai_url'").run()
}
