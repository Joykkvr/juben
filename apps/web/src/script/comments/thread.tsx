import { MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { api, canDeleteComment, canResolveComment } from '@juben/contract'
import type { Comment, Thread } from '@juben/contract'
import { memo } from 'react'
import { ask } from '@/components/ask.tsx'
import { Avatar } from '@/components/avatar.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Menu, MenuItem } from '@/components/ui/menu.tsx'
import { call, useAction } from '@/lib/api.ts'
import { formatDateTime } from '@/lib/format.ts'
import { useSignedIn } from '@/lib/me.ts'
import { startWriting, useDraft } from './drafts.ts'
import type { Writing } from './drafts.ts'

export const Quote = ({ children }: { children: string }) => (
  <blockquote className="line-clamp-3 border-l-2 border-input pl-2 whitespace-pre-line text-muted-foreground">
    {children}
  </blockquote>
)

interface ThreadCardProps {
  thread: Thread
  hideQuote?: boolean
  onWrite: (writing: Writing) => void
}

/** 一条评论和它的回复。几百镜都有评论时，打字不能让它们跟着重画，所以包一层 memo。 */
export const ThreadCard = memo(function ThreadCard({ thread, hideQuote, onWrite }: ThreadCardProps) {
  const { user } = useSignedIn()
  const { run, isPending } = useAction()
  const { id, author, quote, resolved, replies } = thread
  const reply: Writing = { kind: 'reply', of: id }
  const hasDraft = Boolean(useDraft(reply)?.text.trim())
  const resolve = () => run(() => call(api.resolveComment, { params: { id }, body: { resolved: !resolved } }))
  return (
    <article className="grid gap-2.5 rounded-lg border bg-card p-3 text-[13px]">
      {quote && !hideQuote && <Quote>{quote}</Quote>}
      {[thread, ...replies].map((comment) => (
        <CommentRow key={comment.id} comment={comment} onWrite={onWrite} />
      ))}
      {resolved && (
        <p className="text-muted-foreground">
          {resolved.by} 在 {formatDateTime(resolved.at)} 标记已解决
        </p>
      )}
      <div className="-mx-1 -mb-1 flex gap-1 text-muted-foreground">
        {!resolved && (
          <Button size="sm" variant="ghost" onClick={() => onWrite(startWriting(reply))}>
            {hasDraft ? '接着写回复' : '回复'}
          </Button>
        )}
        {canResolveComment(user, author.id) && (
          <Button size="sm" variant="ghost" disabled={isPending} onClick={resolve}>
            {resolved ? '重新打开' : '标记已解决'}
          </Button>
        )}
      </div>
    </article>
  )
})

interface CommentRowProps {
  comment: Comment
  onWrite: (writing: Writing) => void
}

function CommentRow({ comment, onWrite }: CommentRowProps) {
  const { id, author, body, createdAt } = comment
  const { user } = useSignedIn()
  const remove = () =>
    ask({
      title: '删除这条评论？',
      description: '删掉以后找不回来。下面的回复会留着。',
      action: '删除',
      danger: true,
      onSubmit: () => call(api.deleteComment, { params: { id } }),
    })

  return (
    <div data-at={id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1">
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
          {author.id === user.id && (
            <MenuItem onSelect={() => onWrite(startWriting({ kind: 'edit', of: id }, { text: body }))}>修改</MenuItem>
          )}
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
