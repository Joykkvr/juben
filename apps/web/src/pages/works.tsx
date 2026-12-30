import { Add01Icon, FileImportIcon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { api, WEB_LINK } from '@juben/contract'
import type { Post, Waiting, Work } from '@juben/contract'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { Link } from 'wouter'
import { CopyButton } from '@/components/copy-button.tsx'
import { ListState, Shell } from '@/components/shell.tsx'
import { WorkTag } from '@/components/status-tag.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Input } from '@/components/ui/input.tsx'
import { Menu, MenuItem } from '@/components/ui/menu.tsx'
import { call, useAction } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { formatDay, formatMoment } from '@/lib/format.ts'
import { useSignedIn } from '@/lib/me.ts'
import { stateOf, useWorks, WORK_STATES } from '@/lib/works.ts'
import type { WorkState } from '@/lib/works.ts'
import { PasteWorks } from './paste-works.tsx'
import { WorkDialog } from './work-dialog.tsx'

/** 清单里的一行：做好的片子，或者等着做的剧本。 */
interface Row {
  id: string
  title: string
  state: WorkState
  work?: Work
  waiting?: Waiting
}

/** 哪些剧本等着做，做好的片子在哪、发到了哪。大家都能看。 */
export function WorksPage() {
  const canEdit = useSignedIn().user.role !== 'viewer'
  const works = useWorks()
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<WorkState | null>(null)
  /**
   * 正在填哪一条，空的是新加一部。是打开弹窗时看到的样子：开着的时候别人改了，保存时才发现得了。
   * 不放在那一行里：别人刚填过的话，那一行会从「待制作」里消失，弹窗和填的字不能跟着没了。
   */
  const [editing, setEditing] = useState<Pick<Row, 'work' | 'waiting'> | null>(null)
  const [isPasting, setIsPasting] = useState(false)

  const rows: Row[] = [
    ...(works.data?.waiting ?? []).map((waiting) => ({
      id: waiting.scriptId,
      title: waiting.title,
      state: '待制作' as const,
      waiting,
    })),
    ...(works.data?.works ?? []).map((work) => ({ id: work.id, title: work.title, state: stateOf(work), work })),
  ]
  const name = search.trim().toLowerCase()
  const found = rows.filter(({ title }) => title.toLowerCase().includes(name))
  const rowsIn = (state: WorkState) => found.filter((row) => row.state === state)
  const shown = picked ? rowsIn(picked) : WORK_STATES.flatMap(rowsIn)

  return (
    <Shell
      title="成品"
      actions={
        <>
          <Input
            aria-label="搜索成品"
            placeholder="搜索"
            className="w-44 max-sm:w-full"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {canEdit && (
            <>
              {/* 清单还没读到时，看不出哪几部已经有了。读到的可能是早一些的，所以打开时再读一遍。 */}
              <Button
                disabled={!works.data}
                onClick={() => {
                  void works.refetch()
                  setIsPasting(true)
                }}
              >
                <Icon icon={FileImportIcon} />从 Excel 粘贴
              </Button>
              <Button variant="primary" onClick={() => setEditing({})}>
                <Icon icon={Add01Icon} />
                加一部
              </Button>
            </>
          )}
        </>
      }
    >
      <ListState
        query={works}
        isEmpty={rows.length === 0}
        empty={`还没有成品。剧本批准以后会自动出现在这里${canEdit ? '，以前做的可以点「加一部」，或者从 Excel 粘贴' : ''}`}
      >
        <div role="group" aria-label="按状态筛选" className="mb-4 flex flex-wrap gap-1 text-sm">
          {[null, ...WORK_STATES].map((state) => (
            <button
              key={state}
              type="button"
              aria-pressed={picked === state}
              onClick={() => setPicked(state)}
              className="rounded-md px-2.5 py-1 text-muted-foreground tabular-nums hover:text-foreground aria-pressed:bg-secondary aria-pressed:font-medium aria-pressed:text-foreground"
            >
              {state ?? '全部'} {(state ? rowsIn(state) : found).length}
            </button>
          ))}
        </div>
        {shown.length === 0 ? (
          <p className="py-6 text-muted-foreground">
            {!name
              ? `没有${picked ?? ''}的片子`
              : found.length > 0
                ? `「${picked}」里没有这个名字的片子`
                : '没有找到这个名字的片子'}
          </p>
        ) : (
          <div className="rounded-lg border bg-card">
            <div aria-hidden className={cn(COLUMNS, 'border-b py-2 text-[13px] text-muted-foreground max-md:hidden')}>
              <span>片名</span>
              <span>成片在哪</span>
              <span>发到了哪</span>
            </div>
            <ul className="divide-y">
              {shown.map((row) => (
                <WorkRow key={row.id} row={row} onEdit={canEdit ? () => setEditing(row) : null} />
              ))}
            </ul>
          </div>
        )}
      </ListState>
      {isPasting && works.data && <PasteWorks list={works.data} onClose={() => setIsPasting(false)} />}
      {editing && <WorkDialog work={editing.work} waiting={editing.waiting} onClose={() => setEditing(null)} />}
    </Shell>
  )
}

/** 按钮比一行字高，上下让出来，里面的字才和旁边的在一行上。手机上空格子的按钮自己占一行，不用让。 */
const ON_LINE = '-my-1.5'
/** 宽的时候分成几列，手机上一样一样往下排。 */
const COLUMNS =
  'grid grid-cols-[minmax(0,1fr)_2rem] gap-x-6 gap-y-3 px-4 md:grid-cols-[minmax(0,4fr)_minmax(0,4fr)_minmax(0,3fr)_2rem]'

interface WorkRowProps {
  row: Row
  /** 只能看的人是 null。 */
  onEdit: (() => void) | null
}

function WorkRow({ row: { title, state, work, waiting }, onEdit }: WorkRowProps) {
  const { run } = useAction()
  const script = waiting ? { id: waiting.scriptId, project: waiting.project } : work?.script

  const trash = ({ id }: Work) =>
    run(async () => {
      await call(api.trashWork, { params: { id } })
      toast('成品已放进回收站', {
        action: { label: '撤销', onClick: () => run(() => call(api.restore, { body: { type: 'work', id } })) },
      })
    })
  /** 还空着的一格。能改的人点了就填。 */
  const blank = (action: string) =>
    onEdit ? (
      <Button size="sm" className="md:-my-1.5" aria-label={`${action} ${title}`} onClick={onEdit}>
        {action}
      </Button>
    ) : (
      <span className="text-muted-foreground">还没填</span>
    )

  return (
    <li className={cn(COLUMNS, 'py-3')}>
      <div className="grid content-start gap-1">
        <span className="flex min-w-0 items-start gap-2">
          <span className="min-w-0 font-medium wrap-anywhere">{title}</span>
          <WorkTag state={state} />
        </span>
        <span className="flex flex-wrap gap-x-3 text-[13px] text-muted-foreground">
          {script && (
            <Link href={`/scripts/${script.id}`} className="min-w-0 underline wrap-anywhere">
              剧本在「{script.project}」
            </Link>
          )}
          {work && `${work.updatedBy} ${formatMoment(work.updatedAt)}`}
          {waiting && `${formatMoment(waiting.approvedAt)} 批准`}
        </span>
        {work?.note && (
          <p className="text-[13px] whitespace-pre-line text-muted-foreground wrap-anywhere">{work.note}</p>
        )}
      </div>
      <Cell label="成片在哪">
        {work?.place ? <Place text={work.place} title={title} /> : blank(work ? '填位置' : '填成片')}
      </Cell>
      {/* 等着做的只有一个按钮，发到了哪在同一个弹窗里填。 */}
      {work && <Cell label="发到了哪">{work.posts.length > 0 ? <Posts posts={work.posts} /> : blank('填平台')}</Cell>}
      {work && onEdit && (
        <div className="col-start-2 row-start-1 md:col-start-4">
          <Menu
            trigger={
              <Button variant="ghost" size="icon" className={ON_LINE} aria-label={`${title} 的更多操作`}>
                <Icon icon={MoreHorizontalIcon} />
              </Button>
            }
          >
            <MenuItem onSelect={onEdit}>改</MenuItem>
            <MenuItem danger onSelect={() => trash(work)}>
              删除
            </MenuItem>
          </Menu>
        </div>
      )}
    </li>
  )
}

/** 一格。宽的时候名称写在表头，这里只留给读屏软件。 */
const Cell = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid min-w-0 content-start justify-items-start gap-2 text-[13px] leading-5 max-md:col-span-2">
    <span className="text-muted-foreground md:sr-only">{label}</span>
    {children}
  </div>
)

const PIECES = new RegExp(`(${WEB_LINK.source})`, 'i')

/** 成片在哪。里面的网址能点开；没有网址的能复制，拿去在电脑里找。 */
function Place({ text, title }: { text: string; title: string }) {
  if (!WEB_LINK.test(text)) {
    return (
      <span className="flex max-w-full items-start gap-1">
        <span className="min-w-0 wrap-anywhere">{text}</span>
        <CopyButton
          size="sm"
          variant="ghost"
          className={cn(ON_LINE, 'text-muted-foreground')}
          text={text}
          aria-label={`复制 ${title} 的位置`}
        />
      </span>
    )
  }
  return (
    <span className="max-w-full wrap-anywhere">
      {text.split(PIECES).map((piece, index) => (index % 2 ? <Outside key={index} href={piece} /> : piece))}
    </span>
  )
}

const Outside = ({ href, children = href }: { href: string; children?: string }) => (
  <a href={href} target="_blank" rel="noreferrer" className="underline wrap-anywhere">
    {children}
  </a>
)

const Posts = ({ posts }: { posts: Post[] }) => (
  <span className="grid max-w-full gap-1">
    {posts.map(({ platform, url, date }, index) => (
      <span key={index} className="flex min-w-0 flex-wrap gap-x-2">
        <span className="min-w-0 wrap-anywhere">{url ? <Outside href={url}>{platform}</Outside> : platform}</span>
        {date && <span className="text-muted-foreground tabular-nums">{formatDay(`${date}T00:00`)}</span>}
      </span>
    ))}
  </span>
)
