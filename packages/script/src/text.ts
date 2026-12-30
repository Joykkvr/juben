/** 换行变成空格。看不见的控制符、残缺的字也去掉，它们会弄坏导出的 Excel。 */
export const oneLine = (text: string): string => text.replace(/[\p{Cc}\p{Cs}\uFFFE\uFFFF\s]+/gu, ' ').trim()

/** 一行一条，空行不要。 */
export const linesOf = (text: string): string[] =>
  text
    .split(/[\n\r]+/)
    .map(oneLine)
    .filter(Boolean)
