import { Idea01Icon } from '@hugeicons/core-free-icons'
import { AI_AT_ONCE, api, DEFAULT_SEGMENTS, MAX_TOPICS, TOPIC_DAYS } from '@juben/contract'
import type { Topic, TopicScript } from '@juben/contract'
import { DEFAULT_TARGET_SECONDS } from '@juben/script'
import { useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { Link } from 'wouter'
import { ModelOptions } from '@/components/model-options.tsx'
import { SegmentOptions } from '@/components/segment-options.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Dialog } from '@/components/ui/dialog.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Checkbox, Select } from '@/components/ui/input.tsx'
import { useModelChoices } from '@/lib/ai.ts'
import { call, isUnanswered, messageOf, useAction } from '@/lib/api.ts'
import { useFeishu } from '@/lib/feishu.ts'
import { formatDay } from '@/lib/format.ts'
import { ADD_PROVIDER_HREF, PLUGINS_HREF } from '@/lib/hrefs.ts'
import { useSignedIn } from '@/lib/me.ts'
import { WHY_NOTHING } from '@/settings/plugins.tsx'

const NAME = '飞书选题'
/** 还差哪一样没填，点了去哪里填。 */
const TO_FILL = {
  table: { href: PLUGINS_HREF, title: '先填好热点机器人的飞书表格' },
  ai: { href: ADD_PROVIDER_HREF, title: '先加一家文字 AI 供应商' },
}

/** 项目页上的「飞书选题」，在「插件」里打开了才有。没填好时只有管理员看得到，点了去填。 */
export function TopicsButton({ projectId }: { projectId: string }) {
  const { role } = useSignedIn().user
  const { data } = useFeishu()
  const [isOpen, setIsOpen] = useState(false)
  if (!data?.isOn) return null

  const face = (
    <>
      <Icon icon={Idea01Icon} />
      {NAME}
    </>
  )
  if (data.missing) {
    return (
      role === 'admin' && (
        <Button asChild>
          <Link {...TO_FILL[data.missing]}>{face}</Link>
        </Button>
      )
    )
  }
  return (
    <>
      <Button onClick={() => setIsOpen(true)}>{face}</Button>
      {isOpen && <TopicsDialog projectId={projectId} onClose={() => setIsOpen(false)} />}
    </>
  )
}

/** 没有写过的，和上次没写成的，都能勾。 */
const isFree = ({ script }: Topic) => !script || script.state === 'unfinished'

/** 写完要多久。一份两三分钟，多的要排队。 */
const howLong = (count: number) =>
  count <= AI_AT_ONCE
    ? '一般要两三分钟'
    : `每次同时写 ${AI_AT_ONCE} 份，全部写完大约要 ${Math.ceil(count / AI_AT_ONCE) * 3} 分钟`

interface TopicsDialogProps {
  projectId: string
  onClose: () => void
}

/** 列出热点机器人最近选的题，勾上几条，每条建一份剧本让 AI 写。 */
function TopicsDialog({ projectId, onClose }: TopicsDialogProps) {
  const {
    data: topics,
    error,
    isFetching,
    refetch,
  } = useQuery({ queryKey: ['topics'], queryFn: () => call(api.topics) })
  const [picked, setPicked] = useState<string[]>([])
  const [segments, setSegments] = useState(DEFAULT_SEGMENTS)
  const models = useModelChoices()
  /** 没有换过就是先选好的那个。 */
  const [model, setModel] = useState<string>()
  /** 刚才勾的都有人写过了，一份都没有建。 */
  const [isTaken, setIsTaken] = useState(false)
  const writing = useAction()

  const free = (topics ?? []).filter(isFree).map(({ id }) => id)
  // 开着的时候别人写了、飞书里删了的，就不算勾着。
  const chosen = free.filter((id) => picked.includes(id))
  const isFull = chosen.length >= MAX_TOPICS
  const isBlocked = chosen.length === 0 || writing.isPending
  const toggle = (id: string) => {
    setPicked(chosen.includes(id) ? chosen.filter((one) => one !== id) : [...chosen, id])
    setIsTaken(false)
  }
  const write = () =>
    writing.run(async () => {
      const { ids } = await call(api.writeTopics, {
        params: { id: projectId },
        body: { topics: chosen, segments, model },
      })
      if (ids.length === 0) return setIsTaken(true)
      onClose()
      const skipped = chosen.length - ids.length
      toast.success(`AI 正在写 ${ids.length} 份剧本，${howLong(ids.length)}`, {
        description: skipped > 0 && `另外 ${skipped} 条有人写过了，没有再写一份。`,
      })
    })

  return (
    <Dialog
      // 已经送出去了，关掉弹窗也不算取消。
      onClose={() => !writing.isPending && onClose()}
      title={NAME}
      description={`热点机器人最近 ${TOPIC_DAYS} 天选的题。勾上的每条建一份剧本，AI 接着写分镜、台词和发布文案。`}
      className="max-w-2xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden"
    >
      <div className="grid content-start gap-4 overflow-auto">
        {error && (
          <p role="alert" className="flex items-center gap-3 text-[13px] text-destructive">
            <span className="min-w-0 wrap-anywhere">{messageOf(error)}</span>
            <Button size="sm" disabled={isFetching} onClick={() => refetch()}>
              {isFetching ? '正在读…' : '再试一次'}
            </Button>
          </p>
        )}
        {!topics && !error && (
          <p role="status" className="py-6 text-muted-foreground">
            正在读飞书…
          </p>
        )}
        {topics?.length === 0 && (
          <p role="status" className="py-6 text-muted-foreground">
            最近 {TOPIC_DAYS} 天没有选题。{WHY_NOTHING}。
          </p>
        )}
        {batchesOf(topics ?? []).map(([when, batch]) => (
          <section key={when}>
            <h3 className="mb-1.5 text-[13px] text-muted-foreground">{when}</h3>
            <ul className="divide-y rounded-lg border">
              {batch.map((topic) => (
                <TopicRow
                  key={topic.id}
                  topic={topic}
                  isPicked={chosen.includes(topic.id)}
                  isFull={isFull}
                  onToggle={() => toggle(topic.id)}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {topics && topics.length > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-3 text-[13px]">
          {isTaken && (
            <p role="status" className="basis-full text-warning">
              勾的都有人写过了，没有再写一份。
            </p>
          )}
          {/* 提示条一会儿就没了，所以原因也留在这里。 */}
          {writing.error && (
            <p role="alert" className="basis-full text-destructive wrap-anywhere">
              {isUnanswered(writing.error)
                ? '没有收到主机的回话，不知道开始写了没有。网好了以后看看上面，还能勾的就是没有开始。'
                : messageOf(writing.error)}
            </p>
          )}
          <label className="flex items-center gap-2">
            写几格
            <Select className="w-auto" value={segments} onChange={(event) => setSegments(Number(event.target.value))}>
              <SegmentOptions target={DEFAULT_TARGET_SECONDS} />
            </Select>
          </label>
          {models.length > 0 && (
            <label className="flex items-center gap-2">
              用哪个模型
              <Select
                className="w-auto max-w-52"
                value={model ?? models[0]!.key}
                onChange={(event) => setModel(event.target.value)}
              >
                <ModelOptions models={models} />
              </Select>
            </label>
          )}
          <span role="status" className="ml-auto text-muted-foreground">
            {free.length} 条里勾了 {chosen.length} 条{isFull && '，一次最多这么多'}
          </span>
          {/* 不用 disabled：按下以后马上变灰的话，键盘会找不到自己在哪里。 */}
          <Button variant="primary" aria-disabled={isBlocked} onClick={() => !isBlocked && write()}>
            {writing.isPending ? '正在建…' : '开始写'}
          </Button>
        </div>
      )}
    </Dialog>
  )
}

/** 按哪天、几点那一批分开，新的在前面。 */
function batchesOf(topics: Topic[]): [string, Topic[]][] {
  const batches = new Map<string, Topic[]>()
  for (const topic of topics) {
    const when = `${formatDay(`${topic.day}T00:00`)} ${topic.time ?? ''}`.trim()
    batches.set(when, [...(batches.get(when) ?? []), topic])
  }
  return [...batches]
}

interface TopicRowProps {
  topic: Topic
  isPicked: boolean
  /** 勾满了，没勾的不能再勾。 */
  isFull: boolean
  onToggle: () => void
}

/** 剧本名前面和后面的话。 */
const PROGRESS: Record<TopicScript['state'], [string, string?]> = {
  writing: ['AI 正在写'],
  unfinished: ['还没有写成', '，勾上就接着写这一份'],
  written: ['已经写成'],
}

/** 一条选题。写过的只留题目，不能再勾，点剧本名就打开那一份。 */
function TopicRow({ topic, isPicked, isFull, onToggle }: TopicRowProps) {
  const { title, story, score, url, script } = topic
  const id = useId()
  const canPick = isFree(topic)
  const [before, after] = script ? PROGRESS[script.state] : []
  return (
    <li className="flex gap-3 p-3">
      <span className="w-4 shrink-0 pt-0.5">
        {canPick && (
          <Checkbox
            id={id}
            aria-describedby={`${id}-story`}
            checked={isPicked}
            disabled={isFull && !isPicked}
            onChange={onToggle}
          />
        )}
      </span>
      <div className="grid min-w-0 flex-1 gap-1">
        <label htmlFor={id} className="font-medium wrap-anywhere">
          {title}
        </label>
        {canPick && (
          <p
            id={`${id}-story`}
            className="text-[13px] leading-relaxed whitespace-pre-line text-muted-foreground wrap-anywhere"
          >
            {story}
          </p>
        )}
        <p className="flex flex-wrap gap-x-4 text-[13px] text-muted-foreground">
          {score !== null && <span>{score} 分</span>}
          {url && (
            <a href={url} target="_blank" rel="noreferrer" className="underline">
              看原视频
            </a>
          )}
          {script && (
            <span className="min-w-0 wrap-anywhere">
              {before}{' '}
              <Link href={`/scripts/${script.id}`} className="text-foreground underline">
                {script.title}
              </Link>
              {after}
            </span>
          )}
        </p>
      </div>
    </li>
  )
}
