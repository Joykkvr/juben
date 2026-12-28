import { api } from '@juben/contract'
import type { TrashItem } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { askConfirm } from '@/components/ask.tsx'
import { ListState, Shell } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { call, useAction } from '@/lib/api.ts'
import { formatDateTime } from '@/lib/format.ts'
import { useSignedIn } from '@/lib/me.ts'

export function TrashPage() {
  const isAdmin = useSignedIn().user.role === 'admin'
  const trash = useQuery({ queryKey: ['trash'], queryFn: () => call(api.trash) })
  const { run } = useAction()

  const purge = async ({ type, id, name }: TrashItem) => {
    const confirmed = await askConfirm({
      title: `彻底删除「${name}」？`,
      description: type === 'project' ? '项目和里面的所有剧本都会删掉，不能恢复。' : '这份剧本会删掉，不能恢复。',
      action: '彻底删除',
      danger: true,
    })
    if (confirmed) run(() => call(api.purge, { body: { type, id } }))
  }

  return (
    <Shell title="回收站">
      <ListState query={trash} isEmpty={trash.data?.length === 0} empty="回收站是空的">
        <ul className="divide-y rounded-lg border bg-card">
          {trash.data?.map((item) => (
            <li key={item.id} className="flex items-center gap-2 px-4 py-3">
              <div className="grid min-w-0 flex-1 gap-1">
                <span className="truncate font-medium">{item.name}</span>
                <span className="text-[13px] text-muted-foreground">
                  {item.from === null ? '项目' : `剧本，原来在「${item.from}」`} · {formatDateTime(item.deletedAt)} 删除
                </span>
              </div>
              <Button
                size="sm"
                onClick={() => run(() => call(api.restore, { body: { type: item.type, id: item.id } }))}
              >
                恢复
              </Button>
              {isAdmin && (
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => purge(item)}>
                  彻底删除
                </Button>
              )}
            </li>
          ))}
        </ul>
      </ListState>
    </Shell>
  )
}
