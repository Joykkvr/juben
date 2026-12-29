import { Comment01Icon } from '@hugeicons/core-free-icons'
import { Icon } from '@/components/ui/icon.tsx'
import { cn } from '@/lib/cn.ts'

interface CommentMarkProps {
  count: number
  className?: string
  onClick: () => void
}

/** 故事板上的评论条数，样子和编辑器里的一样。没有评论时，悬停才出现。 */
export const CommentMark = ({ count, className, onClick }: CommentMarkProps) => (
  <button
    type="button"
    title={count > 0 ? `${count} 条评论` : '写评论'}
    onClick={onClick}
    className={cn(
      'grid place-items-center',
      count > 0
        ? 'comment-mark'
        : 'size-7 rounded-md bg-card text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-secondary focus-visible:opacity-100',
      className,
    )}
  >
    {count > 0 ? count : <Icon icon={Comment01Icon} />}
  </button>
)
