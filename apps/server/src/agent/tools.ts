import { AGENT_APPS, canEditScript, idSchema, scriptTitle, targetSeconds } from '@juben/contract'
import type { AgentTool } from '@juben/contract'
import {
  applyPatch,
  changedSince,
  DEFAULT_TARGET_SECONDS,
  MAX_SECONDS,
  newBlocks,
  newId,
  PatchError,
  PIECE_TYPES,
  readPieces,
  readScriptDoc,
  seenAfter,
  SHOT_SIZES,
} from '@juben/script'
import type { NewPiece, Patch, Piece, PieceContent, PMNode } from '@juben/script'
import { McpServer } from '@modelcontextprotocol/server'
import type * as Y from 'yjs'
import { z } from 'zod'
import { shownThread } from '../comments/routes.ts'
import { ApiError, lockedError, notFound } from '../errors.ts'
import { createScript, withEditor } from '../scripts/create.ts'
import { liveScript } from '../scripts/routes.ts'
import type { Services } from '../services.ts'
import type { AgentAccess } from './connection.ts'

const GUIDE = `Plume 是公司内部写剧本和分镜的应用。这里读写的是真正的剧本，同事可能正开着一起写，改了他们马上看得到。

剧本从上到下一块一块排着，有三种：
- segment 是格，一格拍成一条视频，有标题和目标时长。它下面、下一格之前的镜都是它的。
- shot 是镜，有时长、景别，和画面 visual、镜头 camera、镜头角度 angle、光影/滤镜/风格 look、音效 sound、台词 dialogue、备注 note。
- text 是普通文字，用 Markdown 写，比如小故事、场景说明、发布文案。

先用 list_scripts 找到剧本，用 read_script 读，再用 edit_script 按编号改。改之前的样子会自动存成一个版本，用户在剧本的「版本」里找得回来。`

const words = (what: string) => z.string().max(10_000).describe(what)
const contentSchema = z
  .strictObject({
    title: words('格的标题，一行'),
    targetSeconds: z.number().min(0).max(MAX_SECONDS).describe('格的目标时长，单位秒。0 表示用剧本默认的'),
    seconds: z.number().min(0).max(MAX_SECONDS).describe('镜的时长，单位秒，最多一位小数。0 表示空着'),
    size: z.enum([...SHOT_SIZES, '无']).describe('镜的景别'),
    visual: words('镜的画面。一行一段，可以有 **粗体** 和 *斜体*'),
    camera: words('镜的镜头运动，一行一段'),
    angle: words('镜的镜头角度，比如「平视」「俯拍」，一行一段'),
    look: words('镜的光影、滤镜和风格，一行一段'),
    sound: words('镜的音效，一行一段'),
    dialogue: words('镜的台词，一句一行，写成「角色：台词」'),
    note: words('镜的备注，一行一段'),
    markdown: z.string().max(100_000).describe('普通文字的 Markdown'),
  } satisfies Record<keyof PieceContent, z.ZodType>)
  .partial()
const pieceSchema = contentSchema.extend({
  type: z.enum(PIECE_TYPES).describe('segment 格，shot 镜，text 普通文字。写在 markdown 里的不会变成格和镜'),
}) satisfies z.ZodType<NewPiece>
const blockId = z.string().describe('一块的编号，read_script 里的 id')
const after = z.string().describe('放在哪一块后面：那一块的编号，或者 start（最前面）、end（最后面）')
const patchShape = {
  insert: z
    .array(z.strictObject({ after, pieces: z.array(pieceSchema).min(1).max(500) }))
    .max(100)
    .describe('插入新的内容。插在同一块后面的，先写的在前面'),
  move: z
    .array(z.strictObject({ ids: z.array(blockId).min(1).max(1000), after }))
    .max(100)
    .describe('挪位置，挪过去以后按 ids 的顺序排。挪一整格，要把里面的镜也都列上'),
  update: z
    .array(contentSchema.extend({ id: blockId }))
    .max(1000)
    .describe('改内容。只写要改的几样，没写的不动；写成空字符串是清空'),
  remove: z
    .array(blockId)
    .max(1000)
    .describe('删除。只删一格的编号，里面的镜会归到上一格；要整格删掉，把里面的镜也都列上'),
} satisfies Record<keyof Patch, z.ZodType>

/** 一次最多给这么多字。Claude Code 和 Codex 遇到太长的结果会截断，要分几次读。 */
const MAX_LENGTH = 12_000
const MAX_SCRIPTS = 100
/** 记着最近给出去的这么多份。 */
const MAX_GIVEN = 50

/** 一样东西一行，数组里的也一个一行：比全挤在一起好读，又比每层都缩进省字。 */
function print(result: object): string {
  const show = (value: unknown): string =>
    Array.isArray(value) && value.length > 0
      ? `[\n${value.map((item) => JSON.stringify(item)).join(',\n')}\n]`
      : JSON.stringify(value)
  if (Array.isArray(result)) return show(result)
  const lines = Object.entries(result).filter(([, value]) => value !== undefined)
  return `{\n${lines.map(([name, value]) => `${JSON.stringify(name)}: ${show(value)}`).join(',\n')}\n}`
}

/** 从第几块开始给一段，返回给到第几块。没有编号的几块跟着前面的一起给。 */
function endOfPage(pieces: Piece[], start: number): number {
  let end = start
  for (let length = 0; end < pieces.length && (length < MAX_LENGTH || !pieces[end]!.id); end += 1) {
    length += JSON.stringify(pieces[end]).length
  }
  return end
}

const segmentsOf = (doc: PMNode, defaultTarget: number) =>
  readPieces(doc, defaultTarget)
    .filter(({ type }) => type === 'segment')
    .map(({ id, title, targetSeconds: target, totalSeconds }) => ({ id, title, targetSeconds: target, totalSeconds }))

const REREAD = '请重新用 read_script 读一遍再改'

/** Agent 能用的工具。serverFor 按来的是谁，给出一套只能碰到允许的项目的；done 等正在做的都做完。 */
export function agentTools({ db, collab, port, version }: Services) {
  /** 每个 version 给出去时，Agent 见到的正文。改的时候拿来看别人动过没有。 */
  const given = new Map<string, { scriptId: string; doc: PMNode }>()
  const give = (scriptId: string, doc: PMNode): string => {
    const id = newId()
    given.set(id, { scriptId, doc })
    if (given.size > MAX_GIVEN) given.delete(given.keys().next().value!)
    return id
  }
  const working = new Set<Promise<unknown>>()
  const urlOf = (id: string): string => `http://127.0.0.1:${port()}/scripts/${id}`

  const serverFor = ({ app, user, projects }: AgentAccess): McpServer => {
    const server = new McpServer({ name: 'plume', title: 'Plume', version }, { instructions: GUIDE })
    const by = AGENT_APPS[app]
    const allowed = projects ? { in: projects } : undefined

    const requireScript = async (id: string) => {
      const where = { AND: [{ id }, liveScript, allowed ? { projectId: allowed } : {}] }
      const script = await db.script.findFirst({ where, include: { project: true } })
      if (!script) throw notFound('剧本')
      return script
    }
    const requireEditor = () => {
      if (user.role !== 'viewer') return
      throw new ApiError('forbidden', `打开 Agent 连接的${user.name}现在只能看，不能写。请换一位管理员重新打开`)
    }

    /** 登记一个工具。出了错，把原因告诉 Agent；想不到的错只说出错了，细节写进日志。 */
    const tool = <S extends z.ZodType>(
      name: AgentTool,
      about: { title: string; description: string; inputSchema: S; isReadOnly?: boolean; isAdding?: boolean },
      work: (args: z.output<S>) => Promise<object>,
    ) => {
      const { title, description, isReadOnly = false, isAdding = false } = about
      const inputSchema: z.ZodType = about.inputSchema
      const annotations = { readOnlyHint: isReadOnly, destructiveHint: !isReadOnly && !isAdding, openWorldHint: false }
      server.registerTool(name, { title, description, inputSchema, annotations }, async (args) => {
        const doing = work(args as z.output<S>)
        working.add(doing)
        try {
          return { content: [{ type: 'text', text: print(await doing) }] }
        } catch (error) {
          let text = '主机出错了，请稍后再试'
          if (error instanceof ApiError) text = error.message
          else if (error instanceof PatchError) text = `一处都没有改：${error.message}`
          else console.error(`[Agent ${name}]`, error)
          return { content: [{ type: 'text', text }], isError: true }
        } finally {
          working.delete(doing)
        }
      })
    }

    tool(
      'list_projects',
      {
        title: '列出项目',
        description: '列出能读写的项目，和每个项目里有几份剧本。',
        inputSchema: z.strictObject({}),
        isReadOnly: true,
      },
      async () => {
        const found = await db.project.findMany({
          where: { deletedAt: null, ...(allowed && { id: allowed }) },
          include: { scripts: { where: { deletedAt: null }, select: { id: true } } },
          orderBy: { createdAt: 'desc' },
        })
        return found.map(({ id, name, scripts }) => ({ id, name, scripts: scripts.length }))
      },
    )

    const requireProject = async (id: string) => {
      const project = await db.project.findFirst({ where: { AND: [{ id, deletedAt: null }, { id: allowed ?? id }] } })
      if (!project) throw notFound('项目')
      return project
    }

    tool(
      'list_scripts',
      {
        title: '找剧本',
        description: `找剧本，最近改过的在前，最多给 ${MAX_SCRIPTS} 份。更早的用 title 或 projectId 缩小范围再找。status：draft 草稿，review 待批准，approved 已批准（只能看）。`,
        inputSchema: z.strictObject({
          projectId: idSchema.optional().describe('只看这个项目里的，list_projects 里的 id'),
          title: z.string().max(120).optional().describe('剧本名里带着这几个字的'),
        }),
        isReadOnly: true,
      },
      async ({ projectId, title }) => {
        if (projectId) await requireProject(projectId)
        const scripts = await db.script.findMany({
          where: {
            ...liveScript,
            ...((projectId || allowed) && { projectId: projectId ?? allowed! }),
            ...(title && { title: { contains: title.trim() } }),
          },
          include: { project: true, ...withEditor },
          orderBy: { updatedAt: 'desc' },
          take: MAX_SCRIPTS,
        })
        return scripts.map((script) => ({
          id: script.id,
          title: script.title,
          project: script.project.name,
          status: script.status,
          segments: script.segmentCount,
          shots: script.shotCount,
          totalSeconds: script.totalTenths / 10,
          updatedAt: script.updatedAt.toISOString(),
          updatedBy: script.updatedBy.name,
        }))
      },
    )

    tool(
      'read_script',
      {
        title: '读剧本',
        description:
          '读一份剧本：从上到下的每一块，带着编号；还有没解决的评论，block 是评论的那一块。改剧本要用到这里的编号和 version。没有编号的（分隔线、代码块）只能看。剧本太长时分几次给：结果里有 next，就把它填进 from 接着读。',
        inputSchema: z.strictObject({
          scriptId: idSchema.describe('list_scripts 里的 id'),
          from: z.string().optional().describe('接着读，填上一次结果里的 next。不填就从头读'),
        }),
        isReadOnly: true,
      },
      async ({ scriptId, from }) => {
        const script = await requireScript(scriptId)
        // 接着读的，还从那一次的正文里给：几段都是同一个时候的，改的时候才看得出别人动过没有。
        const [seen = '', start = '0'] = from?.split('/') ?? []
        const earlier = given.get(seen)
        if (from !== undefined && earlier?.scriptId !== scriptId) {
          throw new ApiError('conflict', '不认识这个 from，请不要填它，从头读一遍')
        }
        const doc = earlier?.doc ?? (await collab.snapshot(scriptId))
        const version = earlier ? seen : give(scriptId, doc)
        const pieces = readPieces(doc, script.defaultTarget)
        const end = endOfPage(pieces, Number(start))
        const blocks = pieces.slice(Number(start), end)
        const threads = await db.comment.findMany({
          where: { scriptId, resolvedAt: null, blockId: { in: blocks.map(({ id }) => id) }, ...shownThread },
          include: {
            author: true,
            replies: { where: { deletedAt: null }, include: { author: true }, orderBy: { createdAt: 'asc' } },
          },
          orderBy: { createdAt: 'asc' },
        })
        return {
          id: script.id,
          title: script.title,
          project: script.project.name,
          status: script.status,
          canEdit: canEditScript(user.role, script.status),
          targetSeconds: script.defaultTarget,
          url: urlOf(script.id),
          version,
          blocks,
          next: end < pieces.length ? `${version}/${end}` : undefined,
          comments: threads.map((thread) => ({
            block: thread.blockId,
            quote: thread.quote,
            by: thread.author.name,
            text: thread.deletedAt ? '（已删除）' : thread.body,
            replies: thread.replies.map(({ author, body }) => `${author.name}：${body}`),
          })),
        }
      },
    )

    tool(
      'create_script',
      {
        title: '新建剧本',
        description: '在一个项目里新建一份剧本。返回它的编号、网址，和每格一共几秒。',
        inputSchema: z.strictObject({
          projectId: idSchema.describe('list_projects 里的 id'),
          title: scriptTitle.describe('剧本名'),
          targetSeconds: targetSeconds
            .default(DEFAULT_TARGET_SECONDS)
            .describe(`每格默认的目标时长，单位秒。不填是 ${DEFAULT_TARGET_SECONDS}`),
          blocks: z.array(pieceSchema).max(2000).describe('从上到下的每一块。空的剧本写 []'),
        }),
        isAdding: true,
      },
      async ({ projectId, title, targetSeconds: defaultTarget, blocks }) => {
        await requireProject(projectId)
        requireEditor()
        const { id } = await createScript(db, user, {
          projectId,
          title,
          defaultTarget,
          doc: { type: 'doc', content: newBlocks(blocks, defaultTarget) },
          versionName: `${by} 写的原稿`,
        })
        const doc = await collab.snapshot(id)
        return { id, url: urlOf(id), version: give(id, doc), segments: segmentsOf(doc, defaultTarget) }
      },
    )

    tool(
      'edit_script',
      {
        title: '改剧本',
        description: `改一份剧本。一次可以改好几处，要么都改，要么一处都不改；没提到的都不动。依次做四样：insert 插入，move 挪位置，update 改内容，remove 删除。
要改、要删的那几块，别人在你读过以后又动过的话，会请你重新读一遍。
返回新的 version（接着改就用它）、added（每处插入的几块的编号），和每格现在一共几秒。`,
        inputSchema: z.strictObject({
          scriptId: idSchema.describe('list_scripts 里的 id'),
          version: z.string().describe('最近一次读或者改这份剧本时，结果里的 version'),
          ...z.object(patchShape).partial().shape,
        }),
      },
      async ({ scriptId, version: seen, insert = [], move = [], update = [], remove = [] }) => {
        const { status, defaultTarget } = await requireScript(scriptId)
        requireEditor()
        if (status === 'approved') throw lockedError('修改')
        const patch: Patch = { insert, move, update, remove }
        if (Object.values(patch).every(({ length }) => length === 0)) throw new PatchError('没有写要改什么')
        const before = given.get(seen)
        if (before?.scriptId !== scriptId) throw new ApiError('conflict', `不认识这个 version，${REREAD}`)

        const touched = [...update.map(({ id }) => id), ...remove]
        let added: string[][] = []
        const change = (ydoc: Y.Doc) => {
          const others = changedSince(before.doc, readScriptDoc(ydoc), touched)
          if (others.length > 0) {
            const which = others.map((id) => `「${id}」`).join('')
            throw new ApiError('conflict', `${which}刚被别人改过，所以一处都没有改。${REREAD}`)
          }
          added = applyPatch(ydoc, patch, defaultTarget)
        }
        const doc = await collab.edit(scriptId, user.id, by, change)
        const now = give(scriptId, seenAfter(before.doc, doc, [...touched, ...added.flat()]))
        return { version: now, added, segments: segmentsOf(doc, defaultTarget) }
      },
    )

    return server
  }
  return { serverFor, done: () => Promise.allSettled(working) }
}
