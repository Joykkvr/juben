import { Add01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { api, projectName } from '@juben/contract'
import type { Project } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { Link } from 'wouter'
import { askText } from '@/components/ask.tsx'
import { ListState, Shell } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Input } from '@/components/ui/input.tsx'
import { Menu, MenuItem } from '@/components/ui/menu.tsx'
import { call, useAction } from '@/lib/api.ts'
import { formatDateTime } from '@/lib/format.ts'
import { useSignedIn } from '@/lib/me.ts'

export function ProjectsPage() {
  const canEdit = useSignedIn().user.role !== 'viewer'
  const [search, setSearch] = useState('')
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => call(api.projects) })
  const shown = (projects.data ?? []).filter(({ name }) => name.includes(search.trim()))
  const { run } = useAction()

  const create = async () => {
    const name = await askText({ title: '新建项目', text: { label: '项目名', schema: projectName }, action: '新建' })
    if (name) run(() => call(api.createProject, { body: { name } }))
  }

  return (
    <Shell
      title="项目"
      actions={
        <>
          <Input
            aria-label="搜索项目"
            placeholder="搜索"
            className="w-44"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {canEdit && (
            <Button variant="primary" onClick={create}>
              <Icon icon={Add01Icon} />
              新建项目
            </Button>
          )}
        </>
      }
    >
      <ListState
        query={projects}
        isEmpty={shown.length === 0}
        empty={search ? '没有找到这个名字的项目' : canEdit ? '还没有项目，先新建一个，剧本都放在项目里' : '还没有项目'}
      >
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
          {shown.map((project) => (
            <ProjectCard key={project.id} project={project} canEdit={canEdit} />
          ))}
        </ul>
      </ListState>
    </Shell>
  )
}

function ProjectCard({ project, canEdit }: { project: Project; canEdit: boolean }) {
  const { run } = useAction()
  const ref = { params: { id: project.id } }

  const rename = async () => {
    const name = await askText({
      title: '改项目名',
      text: { label: '项目名', initial: project.name, schema: projectName },
      action: '保存',
    })
    if (name) run(() => call(api.renameProject, { ...ref, body: { name } }))
  }
  const trash = () =>
    run(async () => {
      await call(api.trashProject, ref)
      toast('项目已放进回收站', {
        action: {
          label: '撤销',
          onClick: () => run(() => call(api.restore, { body: { type: 'project', id: project.id } })),
        },
      })
    })

  return (
    <li className="relative rounded-lg border bg-card hover:border-input">
      <Link href={`/projects/${project.id}`} className="grid gap-6 rounded-lg p-4">
        <span className="line-clamp-2 min-h-10 pr-8 font-medium">{project.name}</span>
        <span className="flex justify-between text-[13px] text-muted-foreground">
          <span>{project.scriptCount} 份剧本</span>
          <span>{formatDateTime(project.updatedAt)}</span>
        </span>
      </Link>
      {canEdit && (
        <div className="absolute top-2 right-2">
          <Menu
            trigger={
              <Button variant="ghost" size="icon" aria-label={`${project.name} 的更多操作`}>
                <Icon icon={MoreHorizontalIcon} />
              </Button>
            }
          >
            <MenuItem onSelect={rename}>改名</MenuItem>
            <MenuItem danger onSelect={trash}>
              删除
            </MenuItem>
          </Menu>
        </div>
      )}
    </li>
  )
}
