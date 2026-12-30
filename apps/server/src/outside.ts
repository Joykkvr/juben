/** 读不懂就是 undefined。系统的报错里带着原文，不能往外传。 */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const MAX_REASON_LENGTH = 200

/** 外面的接口说的原话，要给用户看。可能很长、有换行，还可能带着密钥，所以先抹掉再截短。 */
export function quoted(words: string, ...secrets: string[]): string {
  const line = secrets
    .reduce((text, secret) => text.replaceAll(secret, '***'), words)
    .replace(/\s+/g, ' ')
    .trim()
  // 一个个字地截，不会切开表情。只拆用得着的那一截：对方出了毛病时，整段可能有几十 MB。
  const start = [...line.slice(0, 2 * MAX_REASON_LENGTH + 2)]
  return start.length > MAX_REASON_LENGTH ? `${start.slice(0, MAX_REASON_LENGTH).join('')}……` : line
}
