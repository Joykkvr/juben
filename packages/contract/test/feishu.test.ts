import { expect, it } from 'vitest'
import type { z } from 'zod'
import { api, feishuAppId, feishuSecret, feishuTable } from '../src/index.ts'

const problem = (schema: z.ZodType, value: unknown) => schema.safeParse(value).error?.issues[0]?.message ?? null

it('表格链接只留是哪一个表格，后面带的都去掉', () => {
  const kept = 'https://qinghe.feishu.cn/base/AbCd1234efGH'
  for (const typed of [
    kept,
    `  ${kept}/ `,
    `${kept}?table=tbl123&view=vew456`,
    `${kept}?from=from_copylink`,
    `${kept}/tbl123#x`,
    kept.replace('https://qinghe', 'HTTPS://Qinghe'),
  ]) {
    expect(feishuTable.parse(typed), typed).toBe(kept)
  }
})

it('不是飞书多维表格的链接，说清楚哪里不对', () => {
  expect(problem(feishuTable, ' ')).toBe('表格链接不能为空')
  const notFeishu = '表格链接要以 https:// 开头，而且是飞书（feishu.cn）的网址'
  for (const typed of [
    'AbCd1234efGH',
    '热点机器人 https://qinghe.feishu.cn/base/AbCd1234efGH',
    'http://qinghe.feishu.cn/base/AbCd1234efGH',
    'https://qinghe.feishu.cn.example.com/base/AbCd1234efGH',
    'https://notfeishu.cn/base/AbCd1234efGH',
    'https://docs.qq.com/base/AbCd1234efGH',
  ]) {
    expect(problem(feishuTable, typed), typed).toBe(notFeishu)
  }
  expect(problem(feishuTable, 'https://qinghe.feishu.cn/wiki/AbCd1234efGH')).toBe(
    '这是知识库里的链接，Plume 读不了。要用中间是 /base/ 的多维表格链接',
  )
  for (const path of ['docx/AbCd1234efGH', 'base/', 'base/..%2Fdrive', '']) {
    expect(problem(feishuTable, `https://qinghe.feishu.cn/${path}`), path).toBe(
      '这不是多维表格的链接。打开热点机器人的表格，把浏览器地址栏里的网址整个复制过来',
    )
  }
})

it('App ID 和 App Secret 抄错了能看出来', () => {
  expect(feishuAppId.parse(' cli_a1B2c3 \n')).toBe('cli_a1B2c3')
  for (const typed of ['a1b2c3', 'cli_', 'cli_a1 b2', 'cli_a/../b']) {
    expect(problem(feishuAppId, typed), typed).toBe('App ID 是 cli_ 开头的一串字母和数字，请重新复制')
  }
  expect(feishuSecret.parse(' aB3_x-y ')).toBe('aB3_x-y')
  expect(problem(feishuSecret, 'aB3 xy')).toBe('App Secret 里不能有空格、换行和中文，请重新复制')
  expect(problem(feishuSecret, ' ')).toBe('App Secret 不能为空')
})

it('一次勾 1 到 10 条，写 1 到 6 格', () => {
  const { body } = api.writeTopics
  const some = (count: number) => Array.from({ length: count }, (_, i) => `rec${i}`)
  for (const count of [1, 10]) expect(body.safeParse({ topics: some(count), segments: 2 }).success).toBe(true)
  expect(problem(body, { topics: [], segments: 2 })).toBe('先勾上要写的选题')
  expect(problem(body, { topics: some(11), segments: 2 })).toBe('一次最多写 10 条')
  for (const segments of [0, 7]) expect(body.safeParse({ topics: some(1), segments }).success).toBe(false)
})
