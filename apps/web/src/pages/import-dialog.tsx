import { zodResolver } from '@hookform/resolvers/zod'
import { api, MAX_MARKDOWN_LENGTH, scriptTitle } from '@juben/contract'
import { buildOutline, formatTotal, importMarkdown, scriptSchema } from '@juben/script'
import type { Outline } from '@juben/script'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button.tsx'
import { Dialog, DialogActions } from '@/components/ui/dialog.tsx'
import { Field, Input, Textarea } from '@/components/ui/input.tsx'
import { call, useAction } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { readText } from '@/lib/files.ts'

interface ImportDialogProps {
  projectId: string
  onClose: () => void
  onDone: (scriptId: string) => void
}

const formSchema = z.object({ title: scriptTitle })

/** 粘贴文字或选文件，先预览认出了什么，确认后才新建剧本。 */
export function ImportDialog({ projectId, onClose, onDone }: ImportDialogProps) {
  const [markdown, setMarkdown] = useState('')
  const preview = useMemo(() => {
    if (!markdown.trim()) return null
    const { title, defaultTarget, doc } = importMarkdown(markdown)
    return { title, outline: buildOutline(scriptSchema.nodeFromJSON(doc), defaultTarget) }
  }, [markdown])
  const form = useForm({ resolver: zodResolver(formSchema), defaultValues: { title: '' } })
  const { run, isPending } = useAction()

  // 名字优先用文中的一级标题，其次是文件名。自己改过名字以后就不再动它。
  const load = (text: string, fileName?: string) => {
    setMarkdown(text)
    if (form.formState.dirtyFields.title) return
    form.reset({ title: importMarkdown(text).title || fileName || '未命名剧本' })
  }
  const submit = form.handleSubmit(({ title }) =>
    run(async () => onDone((await call(api.createScript, { body: { projectId, title, markdown } })).id)),
  )

  return (
    <Dialog
      onClose={onClose}
      title="导入剧本"
      description="粘贴文字，或选 .md、.txt 文件。导入后是一份新剧本，不会覆盖已有内容。"
      className="max-w-2xl"
    >
      <form className="grid gap-4" onSubmit={submit}>
        <input
          type="file"
          accept=".md,.txt"
          aria-label="选文件"
          className="text-[13px] text-muted-foreground file:mr-3 file:rounded-md file:border file:border-input file:bg-transparent file:px-3 file:py-1.5 file:text-foreground"
          onChange={async (event) => {
            const file = event.target.files?.[0]
            if (file) load(await readText(file), file.name.replace(/\.[^.]+$/, ''))
          }}
        />
        <Textarea
          aria-label="剧本文字"
          rows={preview ? 6 : 12}
          maxLength={MAX_MARKDOWN_LENGTH}
          placeholder={'**1（2.5s）**\n画面文字……\n镜头：……\n镜头角度：……\n光影：……\n音效：……'}
          value={markdown}
          onChange={(event) => load(event.target.value)}
        />
        {preview && (
          <>
            <Field label="剧本名" error={form.formState.errors.title?.message}>
              {(props) => <Input {...props} {...form.register('title')} />}
            </Field>
            <Preview outline={preview.outline} />
          </>
        )}
        <DialogActions>
          <Button onClick={onClose}>取消</Button>
          <Button type="submit" variant="primary" disabled={!preview || isPending}>
            导入
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}

function Preview({ outline }: { outline: Outline }) {
  if (outline.shotCount === 0) {
    return <p className="text-[13px] text-warning">没有识别到镜头，会作为普通文字导入。</p>
  }
  const unsized = outline.segments.flatMap(({ title, shots }) => {
    const numbers = shots.filter(({ size }) => size === null).map(({ no }) => no)
    return numbers.length > 0 ? [{ title, numbers }] : []
  })
  return (
    <div className="grid gap-2 text-[13px]">
      <p className="font-medium">
        {outline.segmentCount} 格 · {outline.shotCount} 镜 · 共 {formatTotal(outline.totalTenths)} 秒
      </p>
      <ul className="grid max-h-48 gap-1 overflow-auto tabular-nums">
        {outline.segments.map(({ id, title, shots, totalTenths, targetTenths, missing, status }) => (
          <li key={id ?? 'ungrouped'} className="flex gap-3">
            <span className="min-w-0 flex-1 truncate">{title}</span>
            <span className="text-muted-foreground">{shots.length} 镜</span>
            <span className={cn((status === 'mismatch' || status === 'missing') && 'text-destructive')}>
              {missing > 0 && `${missing} 镜没填时长，`}
              {formatTotal(totalTenths)} / {formatTotal(targetTenths)} 秒
            </span>
          </li>
        ))}
      </ul>
      {unsized.length > 0 && (
        <details className="text-muted-foreground">
          <summary className="cursor-pointer">
            {unsized.reduce((sum, { numbers }) => sum + numbers.length, 0)} 镜没识别到景别，先留空，导入后可以自己选
          </summary>
          <ul className="mt-1 grid gap-0.5 pl-4">
            {unsized.map(({ title, numbers }) => (
              <li key={title}>
                {title}：第 {numbers.join('、')} 镜
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
