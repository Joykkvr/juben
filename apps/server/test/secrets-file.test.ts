import { chmodSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { z } from 'zod'
import { SecretsFile } from '../src/secrets-file.ts'
import { temporaryDirectory } from './temporary.ts'

const schema = z.object({ key: z.string() })

function setUp() {
  const directory = temporaryDirectory()
  const secrets = new SecretsFile(directory)
  const file = join(directory, 'secrets.json')
  const both = () => Promise.all(['ai', 'feishu'].map((name) => secrets.read(name, schema)))
  return { directory, secrets, file, both }
}

it('存一把的时候，另一把原样留着，同时存也一样', async () => {
  const { directory, secrets, file, both } = setUp()
  expect(await both()).toEqual([null, null])
  // 旧版的 Plume 存下来的样子，多出来的也不动。
  writeFileSync(file, '{"ai":{"key":"甲"},"以后的":[1]}')
  await secrets.write('feishu', { key: '乙' })
  expect(await both()).toEqual([{ key: '甲' }, { key: '乙' }])
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ 以后的: [1] })

  for (let round = 0; round < 20; round += 1) {
    const [ai, feishu] = [{ key: `甲${round}` }, { key: `乙${round}` }]
    await Promise.all([secrets.write('ai', ai), secrets.write('feishu', feishu)])
    expect(await both()).toEqual([ai, feishu])
  }
  expect(readdirSync(directory)).toEqual(['secrets.json'])
})

it('文件坏了，或者格式不对，当作没有填过，还能重新填', async () => {
  const { secrets, file, both } = setUp()
  for (const text of ['', '{坏的', '[]', '"文字"', 'null', '{"ai":{"key":1}}']) {
    writeFileSync(file, text)
    expect(await both(), text).toEqual([null, null])
    await secrets.write('ai', { key: '甲' })
    expect(await both(), text).toEqual([{ key: '甲' }, null])
  }
})

// Windows 上拿不掉自己的读权限。
it.skipIf(process.platform === 'win32')('文件读不了，不当成空的：不会冲掉另一把，也说清楚怎么办', async () => {
  const { secrets, file, both } = setUp()
  await secrets.write('ai', { key: '甲' })
  chmodSync(file, 0o000)
  expect(await both()).toEqual([null, null])
  await expect(secrets.write('feishu', { key: '乙' })).rejects.toMatchObject({
    code: 'invalid',
    message: `主机读不了放密钥的文件 ${file}，所以没有保存。请在主机那台电脑上改好它的权限，或者删掉它，再把两把密钥都重新填一遍`,
  })
  chmodSync(file, 0o600)
  await secrets.write('feishu', { key: '乙' })
  expect(await both()).toEqual([{ key: '甲' }, { key: '乙' }])
})
