import { api, MAX_WORKS, RequestError, workInput } from '@juben/contract'
import type { Waiting, Work, WorkInput } from '@juben/contract'
import { newId } from '@juben/script'
import { useState } from 'react'
import { toast } from 'sonner'
import { SaveProblem } from '@/components/save-problem.tsx'
import { WorkTag } from '@/components/status-tag.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Dialog, DialogActions } from '@/components/ui/dialog.tsx'
import { Textarea } from '@/components/ui/input.tsx'
import { call, useAction } from '@/lib/api.ts'
import { readSheet } from '@/lib/sheet.ts'
import type { Film } from '@/lib/sheet.ts'
import { readWorks, stateOf } from '@/lib/works.ts'

/** 编号跟着这一次粘贴走：没收到回话时再点一次，主机认得出是同一批。 */
const read = (text: string) => {
  const { films, unused } = readSheet(text)
  return { text, films: films.map((film) => ({ ...film, id: newId() })), unused }
}

interface List {
  waiting: Waiting[]
  works: Work[]
}

/** 对着清单看一遍：哪几部不加，为什么；要加的算哪份剧本的。 */
function check(films: (Film & { id: string })[], { waiting, works }: List) {
  const ours = new Set(films.map(({ id }) => id))
  const taken = new Set(works.filter(({ id }) => !ours.has(id)).map(({ title }) => title))
  const scripts = new Map<string, string | null>()
  // 有几份同名的，分不清是哪一份，就不连。
  for (const { title, scriptId } of waiting) scripts.set(title, scripts.has(title) ? null : scriptId)
  const checked = films.map(({ id, rows, ...film }) => {
    const { data, error } = workInput.safeParse(film)
    const problem = film.title
      ? (error?.issues[0]?.message ?? (taken.has(film.title) ? '清单里已经有同名的' : null))
      : '没有找到片名。有表头的话，要有一列叫「片名」'
    const scriptId = scripts.get(film.title) ?? null
    // 一份剧本只对一部，后面同名的是另外一部。
    if (!problem) scripts.delete(film.title)
    return { id, rows, film: data ?? film, problem, scriptId }
  })
  return {
    checked,
    ready: checked.flatMap(({ id, film, problem, scriptId }) => (problem ? [] : [{ ...film, id, scriptId }])),
  }
}

interface PasteWorksProps {
  list: List
  onClose: () => void
}

/** 以前做的片子，从 Excel 里复制一整块贴进来。先看认得对不对，再一起加。 */
export function PasteWorks({ list, onClose }: PasteWorksProps) {
  const [{ text, films, unused }, setSheet] = useState(() => read(''))
  // 原因写在弹窗里。
  const adding = useAction({ isQuiet: true })
  const undoing = useAction()
  const isAdding = adding.isPending

  const { checked, ready } = check(films, list)
  const isTooMany = ready.length > MAX_WORKS
  const isBlocked = ready.length === 0 || isTooMany || isAdding
  const action = `加 ${ready.length} 部`

  const add = () =>
    adding.run(async () => {
      // 眼前的清单可能旧了：同一张表同事刚贴过的话，会多出一模一样的一批。
      const now = check(films, await readWorks())
      if (JSON.stringify(now.ready) !== JSON.stringify(ready)) {
        throw new RequestError('conflict', '刚才有人改过清单，所以这一次都没有加。看一眼现在要加的几部，再点一次')
      }
      await call(api.addWorks, { body: { works: ready } })
      onClose()
      // 贴错了常常要看一眼清单才发现，多留一会儿。
      toast.success(`加了 ${ready.length} 部`, { duration: 10_000, action: { label: '撤销', onClick: undo } })
    })
  const undo = () =>
    undoing.run(async () => {
      const added = new Set(ready.map(({ id }) => id))
      // 这一会儿里，可能有几部已经被人删掉了。
      const left = (await readWorks()).works.filter(({ id }) => added.has(id))
      await Promise.all(left.map(({ id }) => call(api.trashWork, { params: { id } })))
      toast(`刚加的 ${left.length} 部已放进回收站`)
    })
  // 已经送出去了，关掉弹窗也不算取消。
  const close = () => !isAdding && onClose()

  return (
    <Dialog
      onClose={close}
      isFilled={text !== ''}
      title="从 Excel 粘贴"
      description="在 Excel 里选中整块，复制，贴到下面。一行一部，按「片名、成片在哪、平台、链接、日期、备注」的顺序，空着的不用填；第一行是表头的话，顺序不同也认得。同一部发了几个平台，就写几行。"
      className="max-w-2xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden"
    >
      {/* 每一行按内容的高度来，不然片子多的时候，文字框会被挤扁。留一圈空，不然键盘选中的框会被切掉。 */}
      <div className="-m-1 grid auto-rows-max content-start gap-4 overflow-auto p-1">
        <Textarea
          aria-label="表格"
          rows={films.length > 0 ? 4 : 10}
          wrap="off"
          autoFocus
          readOnly={isAdding}
          placeholder={'好运到了\t飞书云盘/热点\t抖音\thttps://…\t12/30'}
          value={text}
          onChange={(event) => setSheet(read(event.target.value))}
        />
        {checked.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {/* 不加的在最前面，贴得多的时候才看得到。 */}
            {checked
              .toSorted((a, b) => Number(!a.problem) - Number(!b.problem))
              .map(({ id, film, rows, problem, scriptId }) => (
                <FilmRow key={id} film={film} rows={rows} problem={problem} hasScript={scriptId !== null} />
              ))}
          </ul>
        )}
      </div>
      <div className="grid gap-3 text-[13px]">
        <p role="status" className="text-muted-foreground wrap-anywhere">
          {text.trim() && `认出 ${films.length} 部`}
          {ready.length < films.length && `，有 ${films.length - ready.length} 部不加`}
          {text.trim() && '。'}
          {unused.length > 0 && `没有用到：${unused.join('、')}`}
          {isTooMany && <span className="text-warning">一次最多加 {MAX_WORKS} 部，请分几次粘贴</span>}
        </p>
        {adding.error && <SaveProblem error={adding.error} action={action} />}
        <DialogActions>
          {/* 都不用 disabled：按下以后马上变灰的话，键盘会找不到自己在哪里。 */}
          <Button aria-disabled={isAdding} onClick={close}>
            取消
          </Button>
          <Button variant="primary" aria-disabled={isBlocked} onClick={() => !isBlocked && add()}>
            {isAdding ? '正在加…' : action}
          </Button>
        </DialogActions>
      </div>
    </Dialog>
  )
}

interface FilmRowProps {
  film: WorkInput
  /** 由几行合成的。 */
  rows: number
  /** 为什么不加。能加的是 null。 */
  problem: string | null
  hasScript: boolean
}

function FilmRow({ film, rows, problem, hasScript }: FilmRowProps) {
  const { title, place, posts, note } = film
  return (
    <li className="grid gap-1 px-3 py-2 text-[13px] wrap-anywhere">
      <span className="flex items-start gap-2 text-sm font-medium">
        <span className="min-w-0">{title || '（没有片名）'}</span>
        {!problem && <WorkTag state={stateOf(film)} />}
      </span>
      {problem ? (
        <span className="text-warning">不加：{problem}</span>
      ) : (
        <>
          {place && <span>{place}</span>}
          {/* 日期和链接是从格子里找出来的，写全了才看得出认得对不对。 */}
          {posts.map(({ platform, url, date }, index) => (
            <span key={index}>{[platform, date, url].filter(Boolean).join(' ')}</span>
          ))}
          {note && <span className="whitespace-pre-line text-muted-foreground">{note}</span>}
          {rows > 1 && <span className="text-muted-foreground">由 {rows} 行合成</span>}
          {hasScript && <span className="text-muted-foreground">「待制作」里有同名的剧本，加上以后算它的成品</span>}
        </>
      )}
    </li>
  )
}
