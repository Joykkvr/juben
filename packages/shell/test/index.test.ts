import { expect, it } from 'vitest'
import { compareVersions, findInvite } from '../src/index.ts'

it('从一段话里找出邀请链接', () => {
  const link = 'http://192.168.1.10:5190/join#aB3_-x'
  expect(findInvite(`小林，点这个加入：${link} 7 天内有效`)).toBe(link)
  expect(findInvite(link)).toBe(link)
  expect(findInvite('http://192.168.1.10:5190/')).toBeNull()
  expect(findInvite('随便写的')).toBeNull()
})

it('按数字比版本', () => {
  expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0)
  expect(compareVersions('0.3.0', '0.3.1')).toBeLessThan(0)
  expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
})
