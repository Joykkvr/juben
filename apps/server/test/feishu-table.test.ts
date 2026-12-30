import { describe, expect, it, vi } from 'vitest'
import { FeishuClient } from '../src/feishu/client.ts'
import { readTopics, recentDays } from '../src/feishu/table.ts'
import { hangsUp, keepsSilent, refuses } from './fake-ai.ts'
import { dayAgo, divertFeishu, FEISHU, formula, row, startFakeFeishu } from './fake-feishu.ts'
import { later } from './temporary.ts'

async function setUp() {
  const feishu = await startFakeFeishu()
  later(feishu.close)
  later(divertFeishu(feishu.url))
  const client = new FeishuClient(300)
  const read = (more: Partial<typeof FEISHU> = {}) => readTopics(client, { ...FEISHU, ...more })
  /** 问过哪几个接口。 */
  const paths = () => feishu.asked.splice(0).map(({ method, path }) => `${method} ${path.split('/').at(-1)}`)
  return { feishu, read, paths, today: dayAgo(0) }
}

describe('读选题', () => {
  it('从头读到尾：只要能查看表格的凭证，只用读的接口，只要用到的四列', async () => {
    const { feishu, read, today } = await setUp()
    feishu.state.rows = [
      row('rec1', `${today} 15:00 第1条`, '晒年终总结', { story: '小兔子也写了一份。\n写完睡着了。', score: 8 }),
    ]
    expect(await read()).toEqual([
      {
        id: 'rec1',
        day: today.replaceAll('/', '-'),
        time: '15:00',
        no: 1,
        title: '晒年终总结',
        score: 8,
        story: '小兔子也写了一份。\n写完睡着了。',
        url: 'https://www.example.com/share/video/rec1/?from=1',
        text: expect.stringMatching(/^晒年终总结\n总分 8\/10\n来源：抖音\n[^]+写完睡着了。$/) as string,
      },
    ])
    const { appId: client_id, secret: client_secret } = FEISHU
    const authorization = 'Bearer token-1'
    const tables = '/open/open-apis/bitable/v1/apps/AbCd1234efGH/tables'
    expect(feishu.asked).toMatchObject([
      {
        method: 'POST',
        path: '/accounts/oauth/v3/token',
        authorization: undefined,
        body: { grant_type: 'client_credentials', client_id, client_secret, scope: 'bitable:app:readonly' },
      },
      { method: 'GET', path: tables, authorization },
      { method: 'GET', path: `${tables}/tbl1/fields`, authorization },
      {
        method: 'POST',
        path: `${tables}/tbl1/records/search`,
        authorization,
        body: {
          field_names: ['选题编号', '标题', '总分', '本条'],
          sort: [{ field_name: '选题编号', desc: true }],
        },
      },
    ])
  })

  it('新的一批在前面，一批里按第几条排；编号重复的都列；测试的、空的、三天以前的不列', async () => {
    const { feishu, read } = await setUp()
    const [today, yesterday, before, old] = [0, 1, 2, 3].map((days) => dayAgo(days))
    feishu.state.rows = [
      row('测试', '测试 第1条', '测试的'),
      row('旧的', `${old} 15:00 第1条`, '三天以前'),
      row('早先甲', `${before} 第1条`, '没有写几点'),
      row('早先乙', `${before} 第1条`, '编号重复'),
      row('昨晚', `${yesterday} 15:00 第1条`, '昨天下午'),
      row('昨早', `${yesterday} 9:01 第1条`, '昨天上午'),
      row('今3', `${today} 09:00 第3条`, '今天第三条'),
      row('今10', `${today} 09:00 第10条`, '今天第十条'),
      row('今1', `${today} 09:00 第1条`, '今天第一条'),
      {
        record_id: '空的',
        fields: { 选题编号: [{ text: `${today} 09:00 第2条` }], 标题: formula(''), 本条: formula(' \n') },
      },
      { record_id: '没有', fields: {} },
      { record_id: '连这一项都没有' },
    ]
    const topics = await read()
    expect(topics.map(({ id, time }) => [id, time])).toEqual([
      ['今1', '09:00'],
      ['今3', '09:00'],
      ['今10', '09:00'],
      ['昨晚', '15:00'],
      ['昨早', '09:01'],
      ['早先甲', null],
      ['早先乙', null],
    ])
  })

  it('最近 3 天按北京时间算', () => {
    expect(recentDays(new Date('2026-12-31T15:59:59Z'))).toEqual(['2026-12-31', '2026-12-30', '2026-12-29'])
    expect(recentDays(new Date('2026-12-31T16:00:00Z'))).toEqual(['2027-01-01', '2026-12-31', '2026-12-30'])
  })

  it('单元格的几种样子都认得；认不出小故事和链接时，不编', async () => {
    const { feishu, read, today } = await setUp()
    const number = `${today} 15:00 第1条`
    const cells = (fields: object) => {
      feishu.state.rows = [{ record_id: 'rec1', fields: { 选题编号: number, 标题: '甲', 本条: '甲\n乙', ...fields } }]
      return read()
    }
    expect(await cells({})).toMatchObject([{ title: '甲', score: null, story: '乙', url: null, text: '甲\n乙' }])
    const pieces = [
      { text: '甲', type: 'text' },
      { text: '乙', type: 'url', link: 'https://example.com' },
    ]
    expect(await cells({ 标题: pieces })).toMatchObject([{ title: '甲乙' }])
    expect(await cells({ 标题: { type: 1, value: pieces } })).toMatchObject([{ title: '甲乙' }])
    // 标题是空的，就用全文的第一行。
    expect(await cells({ 标题: null })).toMatchObject([{ title: '甲' }])
    for (const [score, shown] of [
      [7, 7],
      ['7', 7],
      [formula(7.5), 7.5],
      [formula(''), null],
      [null, null],
      [formula(0), 0],
    ]) {
      expect(await cells({ 总分: score }), JSON.stringify(score)).toMatchObject([{ score: shown }])
    }
    for (const [link, url] of [
      ['https://example.com/a?b=1', 'https://example.com/a?b=1'],
      ['http://example.com/', 'http://example.com/'],
      ['javascript:alert(1)', null],
      ['在群里', null],
      ['', null],
    ]) {
      expect(await cells({ 本条: `甲\n原文：${link}\n小故事：乙` }), link!).toMatchObject([{ url, story: '乙' }])
    }
    expect(await cells({ 本条: '甲' })).toMatchObject([{ story: '' }])
  })

  it('数据表和列很多时翻页读完', async () => {
    const { feishu, read, paths, today } = await setUp()
    feishu.state.rows = [row('rec1', `${today} 第1条`, '甲')]
    feishu.state.pageSize = 3
    feishu.state.tables = ['一', '二', '三', '每日选题']
    expect(await read()).toHaveLength(1)
    const pages = (name: string, count: number) => Array<string>(count).fill(name)
    expect(paths()).toEqual(['POST token', ...pages('GET tables', 2), ...pages('GET fields', 3), 'POST search'])
  })
})

describe('凭证', () => {
  it('存着接着用，快过期了才换新的', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    later(() => void vi.useRealTimers())
    const { read, paths } = await setUp()
    const reading = ['GET tables', 'GET fields', 'POST search']
    await read()
    expect(paths()).toEqual(['POST token', ...reading])
    vi.setSystemTime(Date.now() + 114 * 60_000)
    await read()
    expect(paths()).toEqual(reading)
    vi.setSystemTime(Date.now() + 2 * 60_000)
    await read()
    expect(paths()).toEqual(['POST token', ...reading])
  })

  it('没读成就丢掉，下次用新的：可能刚开通了权限；换了密钥也不用旧的', async () => {
    const { feishu, read, paths } = await setUp()
    await read()
    feishu.once('fields', refuses(403, { code: 91403, msg: 'FORBIDDEN' }))
    await expect(read()).rejects.toThrow('添加文档应用')
    paths()
    await read()
    expect(paths()[0]).toBe('POST token')
    feishu.state.secret = 'new-secret'
    await expect(read({ secret: 'wrong' })).rejects.toThrow('App Secret 不对')
    await read({ secret: 'new-secret' })
  })
})

describe('读不了的时候说清楚去哪里改', () => {
  it.each([
    ['token', 400, 20048, '飞书里没有这个 App ID，请管理员到「设置」的「AI 写作」里重新填'],
    ['token', 400, 20002, 'App Secret 不对，请管理员到「设置」的「AI 写作」里重新填。在飞书里重置过的话，要填新的'],
    ['token', 400, 20069, '这个飞书应用还不能用，请管理员在飞书开放平台的「版本管理与发布」里发布它'],
    [
      'token',
      400,
      20068,
      '这个飞书应用没有权限，请管理员在飞书开放平台的「权限管理」里开通「查看、评论和导出多维表格」',
    ],
    [
      'tables',
      400,
      99991672,
      '这个飞书应用没有权限，请管理员在飞书开放平台的「权限管理」里开通「查看、评论和导出多维表格」',
    ],
    [
      'tables',
      403,
      91403,
      '这张表格没有让这个飞书应用看。打开表格，在右上角「…」的「更多」里点「添加文档应用」，把它加进去',
    ],
    ['tables', 400, 99991662, '这个飞书应用停用了，请管理员在飞书管理后台的「应用管理」里启用它'],
    ['tables', 400, 99991663, '飞书的登录过期了，再试一次就好'],
    ['tables', 200, 91402, '找不到这张表格，可能删掉了，或者链接填错了'],
    ['search', 200, 1254302, '这张表格开了高级权限，要在「添加文档应用」那里给这个飞书应用「可管理」'],
    ['tables', 400, 99991401, '这个飞书应用开了 IP 白名单，主机不在里面，请管理员在飞书开放平台的「安全设置」里加上'],
    ['tables', 400, 99991403, '公司这个月调用飞书接口的次数用完了，下个月才能接着用'],
    ['tables', 429, 99991400, '飞书太忙了，过一会儿再试'],
    ['search', 200, 1254290, '飞书太忙了，过一会儿再试'],
    ['search', 400, 1254036, '飞书太忙了，过一会儿再试'],
    ['search', 504, 1255040, '飞书太忙了，过一会儿再试'],
    ['search', 200, 1254016, '飞书说：InvalidSort（1254016）'],
  ])('%s %d %d', async (part, status, code, message) => {
    const { feishu, read } = await setUp()
    const said = { 1254016: 'InvalidSort' }[code] ?? '飞书的原话'
    feishu.once(part, refuses(status, part === 'token' ? { code, error_description: said } : { code, msg: said }))
    await expect(read()).rejects.toMatchObject({ code: 'invalid', message })
    // 改好以后马上就能用。
    expect(await read()).toEqual([])
  })

  it('连不上、没有反应、答的不是飞书', async () => {
    const { feishu, read } = await setUp()
    feishu.once('tables', hangsUp)
    await expect(read()).rejects.toThrow('连不上飞书，看看主机那台电脑能不能上网')
    feishu.once('tables', keepsSilent)
    await expect(read()).rejects.toThrow('飞书一直没有反应，可以再试一次')
    feishu.once('tables', refuses(502, '<html>Bad Gateway</html>'))
    await expect(read()).rejects.toThrow('飞书太忙了，过一会儿再试')
    // 公司的网络要先登录时，会答一个网页，或者跳转走。
    for (const answer of [
      refuses(200, '<html>请登录</html>'),
      refuses(302),
      refuses(200, { ok: true }),
      refuses(200, ''),
    ]) {
      feishu.once('tables', answer)
      await expect(read()).rejects.toThrow('收到的不是飞书的回答，看看主机那台电脑能不能上网')
    }
    feishu.once('tables', refuses(200, { code: 0, msg: 'success', data: { items: [{ name: 1 }] } }))
    await expect(read()).rejects.toThrow('收到的不是飞书的回答')
  })

  it('不跟着跳转走，密钥不会发到别的地址', async () => {
    const { feishu, read } = await setUp()
    const other = await startFakeFeishu()
    later(other.close)
    const location = `${other.url}/accounts/oauth/v3/token`
    feishu.once('token', (response) => response.writeHead(307, { location }).end())
    await expect(read()).rejects.toThrow('收到的不是飞书的回答')
    expect(other.asked).toEqual([])
  })

  it('少了数据表、少了哪几列，说得出名字', async () => {
    const { feishu, read } = await setUp()
    feishu.state.columns = ['选题编号', '标题', '日期']
    await expect(read()).rejects.toThrow('「每日选题」里没有「总分」「本条」这几列，可能改过名字')
    feishu.state.tables = ['使用说明', '每日热点']
    await expect(read()).rejects.toThrow('这张表格里没有「每日选题」这个数据表，可能改过名字')
  })

  it('飞书的原话里带着密钥和凭证时抹掉，太长的截短', async () => {
    const { feishu, read } = await setUp()
    feishu.once('token', refuses(400, { code: 1, error_description: `坏了 ${FEISHU.secret}` }))
    await expect(read()).rejects.toThrow('飞书说：坏了 ***（1）')
    feishu.once('tables', refuses(400, { code: 2, msg: `坏了\n token-1 ${'长'.repeat(500)}` }))
    const error = (await read().catch((reason: unknown) => reason)) as Error
    expect(error.message).toMatch(/^飞书说：坏了 \*\*\* 长+……（2）$/)
    expect(error.message.length).toBeLessThan(240)
    feishu.once('tables', refuses(400, { code: 3 }))
    await expect(read()).rejects.toThrow('飞书不接受这次请求（3）')
  })
})
