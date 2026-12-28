/** 32 个字符，去掉了容易看混的 i l o u。256 能被 32 整除，取余不会偏向某些字符。 */
const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'

/**
 * 生成内容块的永久编号，80 位随机数。
 * 不用 crypto.randomUUID：页面从内网 HTTP 打开时，浏览器会禁用它。
 */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  let id = ''
  for (const byte of bytes) id += ALPHABET[byte % 32]
  return id
}
