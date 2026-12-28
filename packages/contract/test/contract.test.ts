import { expect, it } from 'vitest'
import { api, canEditScript, scriptIdOf, documentName, serverMessageSchema } from '../src/index.ts'

it('每个接口的地址加方法都不重复', () => {
  const keys = Object.values(api).map((route) => `${route.method} ${route.path}`)
  expect(new Set(keys).size).toBe(keys.length)
})

it('地址里有编号的接口都声明了参数', () => {
  for (const route of Object.values(api)) {
    const declared = Object.keys(route.params.shape)
    const used = [...route.path.matchAll(/:(\w+)/g)].map((match) => match[1])
    expect([route.path, declared]).toEqual([route.path, used])
  }
})

it('不用登录的接口只有本机进入和加入', () => {
  const open = Object.entries(api).filter(([, route]) => route.access === 'public')
  expect(open.map(([name]) => name)).toEqual(['owner', 'join'])
})

it('只读身份和已批准的剧本都不能改', () => {
  expect([
    canEditScript('viewer', 'draft'),
    canEditScript('editor', 'draft'),
    canEditScript('editor', 'review'),
    canEditScript('admin', 'approved'),
  ]).toEqual([false, true, true, false])
})

it('名字前后空格去掉，空名字给出中文提示', () => {
  expect(api.createProject.body.parse({ name: '  出游 ' })).toEqual({ name: '出游' })
  expect(api.createProject.body.safeParse({ name: ' ' }).error!.issues[0]!.message).toBe('项目名不能为空')
})

it('协作文档名和剧本编号能互相换算', () => {
  expect(scriptIdOf(documentName('0123456789abcdef'))).toBe('0123456789abcdef')
  expect(scriptIdOf('script:../x')).toBeNull()
})

it('不认识的通知会被拒绝', () => {
  expect(serverMessageSchema.safeParse({ t: '别的' }).success).toBe(false)
})
