/** 主机程序启动时先跑这个。主机自己的代码里，GitHub 的地址是写死的，没有给测试留开关。 */
import process from 'node:process'

const { fetch } = globalThis
const { FAKE_GITHUB } = process.env
globalThis.fetch = (to, init) => {
  if (!String(to).startsWith('https://')) return fetch(to, init)
  if (!FAKE_GITHUB) return Promise.reject(new TypeError('测试时不连外面'))
  return fetch(String(to).replace('https://github.com', FAKE_GITHUB), init)
}
