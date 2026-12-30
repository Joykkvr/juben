import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { zodResolver } from '@hookform/resolvers/zod'
import { api, findLinks, MAX_POSTS, platformOf, PLATFORMS, RequestError, workInput } from '@juben/contract'
import type { Post, Waiting, Work, WorkInput } from '@juben/contract'
import { newId } from '@juben/script'
import { useEffect, useId, useRef, useState } from 'react'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { SaveProblem } from '@/components/save-problem.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Dialog, DialogActions } from '@/components/ui/dialog.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Field, Input, Textarea } from '@/components/ui/input.tsx'
import { call, useAction } from '@/lib/api.ts'
import { isoDay } from '@/lib/format.ts'
import { mergeWork } from '@/lib/merge-work.ts'
import type { Merged } from '@/lib/merge-work.ts'
import { readWorks, stateOf, useWorks } from '@/lib/works.ts'

const NO_POST: Post = { platform: '', url: '', date: '' }
/** 表单里至少留一行，给人填平台。 */
const toForm = ({ title, place, posts, note }: WorkInput) => ({
  title,
  place,
  posts: posts.length > 0 ? posts : [NO_POST],
  note,
})

interface WorkDialogProps {
  /** 改哪一部。 */
  work?: Work
  /** 照哪份剧本填。两样都没有就是手工加一部。 */
  waiting?: Waiting
  onClose: () => void
}

/** 填一部片子在哪、发到了哪。 */
export function WorkDialog({ work, waiting, onClose }: WorkDialogProps) {
  const [id] = useState(newId)
  /** 填的是清单里的哪一条，那时是什么样子。还没有的话是空的。 */
  const [seen, setSeen] = useState(work)
  /** 撞上别人刚填的，两个人的合在一起以后，有什么要说的。 */
  const [merged, setMerged] = useState<Merged | null>(null)
  const { data: list } = useWorks()
  const before: WorkInput = seen ?? { title: waiting?.title ?? '', place: '', posts: [], note: '' }
  const form = useForm({
    resolver: zodResolver(workInput),
    defaultValues: toForm(before),
    // 它按登记的先后来找，不一定是最上面的那一格，下面自己找。
    shouldFocusError: false,
  })
  const { control, register, getValues, setValue } = form
  const { errors, isDirty, isSubmitted, submitCount, defaultValues } = form.formState
  const { fields, append, remove, update } = useFieldArray({ control, name: 'posts' })
  // 原因都写在弹窗里。
  const saving = useAction({ isQuiet: true })
  const isSaving = saving.isPending
  const platforms = useId()
  const more = useRef<HTMLButtonElement>(null)
  const area = useRef<HTMLDivElement>(null)

  // 从最上面那一处改起。原因写在那一格下面，也要看得到。
  useEffect(() => {
    area.current!.querySelector<HTMLElement>('[aria-invalid=true]')?.focus()
    area.current!.querySelector('[role=alert]')?.scrollIntoView({ block: 'nearest' })
  }, [submitCount])

  // 差什么就从什么填起。
  const [start] = useState(() =>
    !defaultValues?.title ? 'title' : !defaultValues.place ? 'place' : work?.posts.length ? 'title' : 'platform',
  )
  const title = useWatch({ control, name: 'title' }).trim()
  const isNew = !seen && !waiting
  const [twin, another] = isNew ? (list?.waiting ?? []).filter((one) => one.title === title) : []
  const scriptId = waiting?.scriptId ?? (another ? null : (twin?.scriptId ?? null))
  const nameHint = another
    ? '「待制作」里有几份同名的剧本。照哪一份做的，就关掉这里，点它那一行的「填成片」'
    : twin
      ? '「待制作」里有同名的剧本，加上以后算它的成品'
      : // 没收到回话时，清单里那一部可能就是刚存的这一部。
        isNew && list?.works.some((one) => one.title === title && one.id !== id)
        ? '清单里已经有一部同名的'
        : ''

  /** 点过保存以后，改一格就全部重新看一遍：一格对不对，常常要看别的格。 */
  const recheck = () => isSubmitted && form.trigger()
  /** 链接那一格只留下网址，再认出是哪个平台。一次有几个网址的，多的另起几行。没有网址就不动。 */
  const takeLinks = (index: number, text: string): boolean => {
    const [link, ...others] = findLinks(text)
    if (!link) return false
    setValue(`posts.${index}.url`, link)
    const platform = getValues(`posts.${index}.platform`).trim()
    const site = platformOf(link)
    // 写着另一家的，是换了链接；自己起的名字不动。
    if (!platform || (PLATFORMS.includes(platform) && PLATFORMS.includes(site))) {
      setValue(`posts.${index}.platform`, site)
    }
    if (others.length > 0) {
      append(
        others.map((url) => ({ platform: platformOf(url), url, date: '' })),
        { shouldFocus: false },
      )
    }
    void recheck()
    return true
  }
  const tidy = (index: number) => takeLinks(index, getValues(`posts.${index}.url`))
  const drop = (index: number) => {
    // 按钮跟着这一行没了，先给键盘找个地方。
    more.current?.focus()
    if (fields.length > 1) remove(index)
    else update(index, NO_POST)
    void recheck()
  }

  const send = (input: WorkInput) =>
    seen
      ? call(api.updateWork, { params: { id: seen.id }, body: { ...input, updatedAt: seen.updatedAt, editId: id } })
      : call(api.addWorks, { body: { works: [{ ...input, id, scriptId }] } })
  /** 别人刚填过、改过：两个人的合在一起，看一眼，再点一次保存就行。 */
  const catchUp = async (mine: WorkInput) => {
    const { works } = await readWorks()
    const now = works.find((one) => (seen ? one.id === seen.id : scriptId && one.script?.id === scriptId))
    if (!now) return
    const next = mergeWork(before, mine, now)
    form.reset(toForm(next.work), { keepDefaultValues: true })
    setMerged(next)
    setSeen(now)
  }
  const save = form.handleSubmit((input) => {
    if (isSaving) return
    saving.run(async () => {
      try {
        await send(input)
      } catch (error) {
        // 这时读不到清单也不要紧，再点一次保存还会走到这里。
        if (error instanceof RequestError && error.code === 'conflict') await catchUp(input).catch(() => {})
        throw error
      }
      onClose()
      // 正在按状态筛选的话，这一行可能已经不在眼前了，所以说一声。
      toast.success(`「${input.title}」${stateOf(input)}`)
    })
  })
  // 已经送出去了，关掉弹窗也不算取消。
  const close = () => !isSaving && onClose()

  const who = seen?.updatedBy
  /** 两个人都改过的一格，对方写的是什么。 */
  const theirs = (key: keyof Merged['clashes']) => {
    const text = merged?.clashes[key]
    return text === undefined ? undefined : text ? `${who}写的是「${text}」` : `${who}把这一格清空了`
  }
  const news = merged && [
    merged.isReplaced && `没动过的几格，已经换成${who}填的。`,
    Object.keys(merged.clashes).length > 0 && `两个人都填了的留着你写的，${who}写的在那一格下面。`,
    merged.isJoined && '发到了哪，两个人填的合在了一起。',
  ]

  return (
    <Dialog
      onClose={close}
      isFilled={isDirty}
      title={seen ? '改成品' : waiting ? '填成片' : '加一部成品'}
      className="max-w-2xl grid-rows-[auto_minmax(0,1fr)] overflow-hidden"
    >
      <form
        className="grid min-h-0 grid-rows-[minmax(0,1fr)_auto] gap-4"
        onSubmit={(event) => {
          // 打字换了链接，直接按回车的，也要认一遍是哪个平台。
          for (const index of fields.keys()) tidy(index)
          void save(event)
        }}
        onChange={recheck}
      >
        {/* 留一圈空，不然键盘选中的框会被切掉。 */}
        <div ref={area} className="-m-1 grid content-start gap-4 overflow-auto p-1">
          <Field label="片名" hint={theirs('title') ?? nameHint} error={errors.title?.message}>
            {(props) => <Input {...props} {...register('title')} readOnly={isSaving} autoFocus={start === 'title'} />}
          </Field>
          <Field
            label="成片在哪"
            hint={theirs('place') ?? '云盘里的链接，或者在哪台电脑、NAS 的哪个文件夹'}
            error={errors.place?.message}
          >
            {(props) => <Input {...props} {...register('place')} readOnly={isSaving} autoFocus={start === 'place'} />}
          </Field>
          <fieldset className="grid min-w-0 gap-2">
            <legend className="mb-1.5 text-[13px] font-medium">
              发到了哪
              <span className="ml-2 font-normal text-muted-foreground">平台、链接、哪天发的，还没发就空着</span>
            </legend>
            <datalist id={platforms}>
              {PLATFORMS.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            {fields.map((field, index) => {
              const name = `第 ${index + 1} 个平台`
              const problems = errors.posts?.[index]
              const problem = `${platforms}-${index}`
              const box = (key: keyof Post, label: string) => ({
                'aria-label': label,
                'aria-invalid': Boolean(problems?.[key]),
                'aria-describedby': problems?.[key] ? problem : undefined,
                readOnly: isSaving,
              })
              return (
                <div
                  key={field.id}
                  className="grid grid-cols-[minmax(0,1fr)_2rem] items-center gap-2 max-sm:border-b max-sm:pb-3 sm:grid-cols-[8rem_minmax(0,1fr)_9rem_2rem]"
                >
                  <Input
                    {...box('platform', name)}
                    {...register(`posts.${index}.platform`)}
                    list={platforms}
                    placeholder="平台"
                    // 合在一起以后这几行会整个换掉，不能又把光标抢过来。
                    autoFocus={start === 'platform' && index === 0 && !merged}
                  />
                  <Input
                    {...box('url', `${name}的链接`)}
                    {...register(`posts.${index}.url`, { onBlur: () => tidy(index) })}
                    // 格子里已经有链接的，再贴就是要换掉，不管光标在哪。
                    onPaste={(event) =>
                      !isSaving && takeLinks(index, event.clipboardData.getData('text')) && event.preventDefault()
                    }
                    placeholder="链接，整段分享的话贴进来就行"
                    className="max-sm:col-span-2 max-sm:row-start-2"
                  />
                  <Input
                    {...box('date', `${name}的发布日期`)}
                    {...register(`posts.${index}.date`)}
                    type="date"
                    // 年份只打两位的话，会接着后面的变成公元 26 年、2612 年，浏览器看了范围才拦得住。
                    min="2000-01-01"
                    max={isoDay(new Date())}
                    className="max-sm:col-span-2 max-sm:row-start-3"
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`去掉${name}`}
                    className="max-sm:col-start-2 max-sm:row-start-1"
                    aria-disabled={isSaving}
                    onClick={() => !isSaving && drop(index)}
                  >
                    <Icon icon={Cancel01Icon} />
                  </Button>
                  {problems && (
                    <p id={problem} role="alert" className="col-span-full text-[13px] text-destructive">
                      {[problems.platform, problems.url, problems.date].flatMap((one) => one?.message ?? []).join('；')}
                    </p>
                  )}
                </div>
              )
            })}
            {errors.posts?.root && (
              <p role="alert" className="text-[13px] text-destructive">
                {errors.posts.root.message}
              </p>
            )}
            {fields.length < MAX_POSTS && (
              <Button
                ref={more}
                size="sm"
                className="justify-self-start"
                aria-disabled={isSaving}
                onClick={() => !isSaving && append(NO_POST)}
              >
                再加一个平台
              </Button>
            )}
          </fieldset>
          <Field label="备注" hint={theirs('note')} error={errors.note?.message}>
            {(props) => <Textarea {...props} {...register('note')} readOnly={isSaving} rows={2} />}
          </Field>
        </div>
        <div className="grid gap-3">
          {saving.error && <SaveProblem error={saving.error} />}
          {news && (
            <p role="status" className="text-[13px] text-muted-foreground">
              {news}
            </p>
          )}
          <DialogActions>
            {/* 都不用 disabled：按下以后马上变灰的话，键盘会找不到自己在哪里。 */}
            <Button aria-disabled={isSaving} onClick={close}>
              取消
            </Button>
            <Button type="submit" variant="primary" aria-disabled={isSaving}>
              {isSaving ? '正在保存…' : '保存'}
            </Button>
          </DialogActions>
        </div>
      </form>
    </Dialog>
  )
}
