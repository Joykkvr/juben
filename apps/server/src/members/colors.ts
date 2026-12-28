/** 每个人的光标和标记颜色，深浅两种背景上都看得清。 */
const COLORS = [
  '#e5484d',
  '#3e8bff',
  '#30a46c',
  '#e08700',
  '#8e4ec6',
  '#12a5b0',
  '#d6409f',
  '#7a8b00',
  '#a8653a',
  '#5b6ee1',
]

export const nextColor = (count: number): string => COLORS[count % COLORS.length]!
