import { expect, it } from 'vitest'
import { freeName, isFaint, isHex, isTaken, lightOf, PRESETS, textOn, themesOf } from '../src/lib/accent.ts'

const lightness = (hex: string) => Number(/oklch\(([\d.]+)/.exec(lightOf(hex))![1])

it('浅色界面里压暗到刚好看得清，本来就够暗的不动', () => {
  expect(lightOf('#D4F53C')).toMatch(/^oklch\(0\.6\d* 0\.\d+ 119\.\d+\)$/)
  for (const { primary, brand2, brand3, brand4 } of PRESETS) {
    for (const hex of [primary, brand2, brand3, brand4]) expect(lightness(hex)).toBeLessThan(0.72)
  }
  expect(lightness('#202020')).toBeCloseTo(0.24, 1)
  expect(lightness('#FFFFFF')).toBeGreaterThan(0.5)
})

it('颜色上的字，挑黑白里看得更清楚的', () => {
  expect(textOn('#D4F53C')).toBe('#0A0A0B')
  expect(textOn('#1A2B8C')).toBe('#FFFFFF')
})

it('深色界面里看不清的要提醒，自带的都看得清', () => {
  expect(isFaint('#1A2B8C')).toBe(true)
  expect(PRESETS.every(({ primary }) => !isFaint(primary))).toBe(true)
})

it('改过的自带主题还在原来的位置，自己加的排在后面', () => {
  const colors = { primary: '#FFFFFF', brand2: '#FFFFFF', brand3: '#FFFFFF', brand4: '#FFFFFF' }
  const themes = themesOf([
    { id: 'mine', name: '我的', ...colors },
    { id: 'violet', name: '葡萄', ...colors },
  ])
  expect(themes.map(({ name }) => name)).toEqual([
    '青柠',
    '葡萄',
    '信号橙',
    '冰川青',
    '珊瑚粉',
    '柠檬黄',
    '钴蓝',
    '我的',
  ])
  expect(isTaken(themes, ' 我的 ')).toBe(true)
  expect(isTaken(themes, '我的', 'mine')).toBe(false)
  expect(freeName(themes, '我的')).toBe('我的 2')
  expect(freeName(themes, '新主题')).toBe('新主题')
})

it('颜色要写全六位', () => {
  expect(['#D4F53C', '#d4f53c'].every(isHex)).toBe(true)
  expect(['D4F53C', '#D4F', '#D4F53', '#D4F53CC', '#GGGGGG'].some(isHex)).toBe(false)
})
