/**
 * 最长的一串从小到大的数，返回它们的下标。
 * 换过顺序以后，这一串就是没动的，其余的是挪过的。一样长时，留下分量重的。
 */
export function longestRun(order: readonly number[], weightOf: (index: number) => number = () => 1): Set<number> {
  const best: number[] = []
  const before: number[] = []
  let end = -1
  order.forEach((value, i) => {
    best[i] = 0
    before[i] = -1
    for (let j = 0; j < i; j += 1) {
      if (order[j]! < value && best[j]! >= best[i]) {
        best[i] = best[j]!
        before[i] = j
      }
    }
    best[i] = best[i] + weightOf(i)
    if (end < 0 || best[i] > best[end]!) end = i
  })
  const run = new Set<number>()
  for (let i = end; i >= 0; i = before[i]!) run.add(i)
  return run
}
