import { MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { api, canDeleteComment, canResolveComment } from '@juben/contract'
import type { Comment, Thread } from '@juben/contract'
import { memo, useState } from 'react'
import { askConfirm } from '@/components/ask.tsx'
import { Avatar } from '@/components/avatar.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Menu, MenuItem } from '@/components/ui/menu.tsx'
import { call, useAction } from '@/lib/api.ts'
import { formatDateTime } from '@/lib/format.ts'
import { useSignedIn } from '@/lib/me.ts'
import { Composer } from './composer.tsx'
import { dropDraft, saveDraft, useDrafts } from './drafts.ts'

export const Quote = ({ children }: { children: string }) => (
  <blockquote className="line-clamp-3 border-l-2 border-input pl-2 whitespace-pre-line text-muted-foreground">
    {children}
  </blockquote>
)

interface ThreadCardProps {
  thread: Thread
  hideQuote?: boolean
}

/** 一条评论和它的回复。几百镜都有评论时，打字不能让它们跟着重画，所以包一层 memo。 */
export const ThreadCard = memo(function ThreadCard({ thread, hideQuote }: ThreadCardProps) {
  const { user } = useSignedIn()
  const { run, isPending } = useAction()
  const { id, author, quote, resolved, replies } = thread
  const draft = `reply:${id}`
  const [isReplying, setReplying] = useState(() => Boolean(useDrafts.getState()[draft]))
  const resolve = () => run(() => call(api.resolveComment, { params: { id }, body: { resolved: !resolved } }))
  return (
    <article className="grid gap-2.5 rounded-lg border bg-card p-3 text-[13px]">
      {quote && !hideQuote && <Quote>{quote}</Quote>}
      {[thread, ...replies].map((comment) => (
        <CommentRow key={comment.id} comment={comment} />
      ))}
      {resolved && (
        <p className="text-muted-foreground">
          {resolved.by} 在 {formatDateTime(resolved.at)} 标记已解决
        </p>
      )}
      {isReplying && !resolved ? (
        <Composer
          draft={draft}
          placeholder="回复"
          action="回复"
          onSend={(body) => call(api.replyComment, { params: { id }, body: { body } })}
          onClose={() => setReplying(false)}
        />
      ) : (
        <div className="-mx-1 -mb-1 flex gap-1 text-muted-foreground">
          {!resolved && (
            <Button size="sm" variant="ghost" onClick={() => setReplying(true)}>
              回复
            </Button>
          )}
          {canResolveComment(user, author.id) && (
            <Button size="sm" variant="ghost" disabled={isPending} onClick={resolve}>
              {resolved ? '重新打开' : '标记已解决'}
            </Button>
          )}
        </div>
      )}
    </article>
  )
})

function CommentRow({ comment: { id, author, body, createdAt } }: { comment: Comment }) {
  const { user } = useSignedIn()
  const { run } = useAction()
  const draft = `edit:${id}`
  const isEditing = useDrafts((drafts) => drafts[draft] !== undefined)
  const isMine = author.id === user.id
  const remove = async () => {
    const isSure = await askConfirm({
      title: '删除这条评论？',
      description: '删掉以后找不回来。下面的回复会留着。',
      action: '删除',
      danger: true,
    })
    if (isSure) run(() => call(api.deleteComment, { params: { id } }))
  }

  if (isEditing) {
    return (
      <Composer
        draft={draft}
        placeholder="修改评论"
        action="保存"
        onSend={(next) => call(api.editComment, { params: { id }, body: { body: next } })}
        onClose={() => dropDraft(draft)}
      />
    )
  }
  return (
    <div data-comment className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1">
      <Avatar person={author} />
      <span className="truncate">
        <b className="font-medium">{author.name}</b>{' '}
        <time dateTime={createdAt} className="text-muted-foreground tabular-nums">
          {formatDateTime(createdAt)}
        </time>
      </span>
      {body !== null && canDeleteComment(user, author.id) && (
        <Menu
          trigger={
            <Button variant="ghost" size="icon" aria-label="这条评论的更多操作" className="-my-1 text-muted-foreground">
              <Icon icon={MoreHorizontalIcon} />
            </Button>
          }
        >
          {isMine && <MenuItem onSelect={() => saveDraft(draft, body)}>修改</MenuItem>}
          <MenuItem danger onSelect={remove}>
            删除
          </MenuItem>
        </Menu>
      )}
      <p className="col-span-2 col-start-2 leading-relaxed wrap-anywhere whitespace-pre-wrap">
        {body ?? <span className="text-muted-foreground">这条评论已删除</span>}
      </p>
    </div>
  )
}
