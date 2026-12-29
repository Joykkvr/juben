import { zodResolver } from '@hookform/resolvers/zod'
import { Add01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { api, personName, ROLE_LABELS, roleSchema } from '@juben/contract'
import type { Invite, Member, Role } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { ask } from '@/components/ask.tsx'
import { Avatar } from '@/components/avatar.tsx'
import { ListState, Shell } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Dialog, DialogActions } from '@/components/ui/dialog.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Field, Input, Select } from '@/components/ui/input.tsx'
import { Menu, MenuItem } from '@/components/ui/menu.tsx'
import { call, useAction } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { copyText } from '@/lib/files.ts'
import { formatDate, formatDateTime } from '@/lib/format.ts'

const roleOptions = roleSchema.options.map((role) => (
  <option key={role} value={role}>
    {ROLE_LABELS[role]}
  </option>
))

export function MembersPage() {
  const members = useQuery({ queryKey: ['members'], queryFn: () => call(api.members) })
  const [isAdding, setAdding] = useState(false)
  const [invite, setInvite] = useState<Invite | null>(null)
  return (
    <Shell
      title="成员"
      actions={
        <Button variant="primary" onClick={() => setAdding(true)}>
          <Icon icon={Add01Icon} />
          邀请成员
        </Button>
      }
    >
      <ListState query={members} isEmpty={false} empty={null}>
        <ul className="divide-y rounded-lg border bg-card">
          {members.data?.map((member) => (
            <MemberRow key={member.id} member={member} onInvite={setInvite} />
          ))}
        </ul>
      </ListState>
      {isAdding && <AddMember onClose={() => setAdding(false)} onInvite={setInvite} />}
      {invite && <InviteDialog invite={invite} onClose={() => setInvite(null)} />}
    </Shell>
  )
}

function statusOf({ disabled, inviteExpiresAt, devices }: Member): string {
  if (disabled) return '已停用'
  if (inviteExpiresAt) return `邀请 ${formatDate(inviteExpiresAt)} 前有效`
  return devices.length > 0 ? `${devices.length} 台电脑` : '还没加入，邀请已过期'
}

function MemberRow({ member, onInvite }: { member: Member; onInvite: (invite: Invite) => void }) {
  const { run } = useAction()
  const ref = { params: { id: member.id } }
  const update = (body: { name?: string; role?: Role; disabled?: boolean }) => call(api.updateMember, { ...ref, body })

  const rename = () =>
    ask({
      title: '改名字',
      text: { label: '名字', initial: member.name, schema: personName },
      action: '保存',
      onSubmit: (name) => update({ name }),
    })
  const disable = () =>
    ask({
      title: `停用「${member.name}」？`,
      description: '这个人的所有电脑立刻退出，写过的内容都保留。以后可以恢复。',
      action: '停用',
      danger: true,
      onSubmit: () => update({ disabled: true }),
    })

  return (
    <li className="grid gap-2 px-4 py-3">
      <div className={cn('flex items-center gap-3', member.disabled && 'opacity-60')}>
        <Avatar person={member} />
        <span className="min-w-0 flex-1 truncate font-medium">{member.name}</span>
        <span className="text-[13px] text-muted-foreground">{statusOf(member)}</span>
        <Select
          aria-label={`${member.name} 的身份`}
          className="w-24"
          value={member.role}
          disabled={member.isOwner || member.disabled}
          onChange={(event) => {
            // 先读出来。等到发请求时，选框已经变回原来的身份了。
            const role = roleSchema.parse(event.target.value)
            run(() => update({ role }))
          }}
        >
          {roleOptions}
        </Select>
        <Menu
          trigger={
            <Button variant="ghost" size="icon" aria-label={`${member.name} 的更多操作`}>
              <Icon icon={MoreHorizontalIcon} />
            </Button>
          }
        >
          <MenuItem onSelect={rename}>改名</MenuItem>
          {member.disabled ? (
            <MenuItem onSelect={() => run(() => update({ disabled: false }))}>恢复</MenuItem>
          ) : (
            <MenuItem onSelect={() => run(async () => onInvite(await call(api.inviteMember, ref)))}>
              再发一个邀请
            </MenuItem>
          )}
          {!member.isOwner && !member.disabled && (
            <MenuItem danger onSelect={disable}>
              停用
            </MenuItem>
          )}
        </Menu>
      </div>
      {member.devices.map((device) => (
        <div key={device.id} className="flex items-center gap-3 pl-10 text-[13px] text-muted-foreground">
          <span className="min-w-0 flex-1 truncate">
            {device.name}，{formatDateTime(device.lastSeenAt)} 用过
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => run(() => call(api.revokeDevice, { params: { id: device.id } }))}
          >
            让它退出
          </Button>
        </div>
      ))}
    </li>
  )
}

function AddMember({ onClose, onInvite }: { onClose: () => void; onInvite: (invite: Invite) => void }) {
  const { run, isPending } = useAction()
  const form = useForm({
    resolver: zodResolver(api.createMember.body),
    defaultValues: { name: '', role: 'editor' as Role },
  })
  const submit = form.handleSubmit((body) =>
    run(async () => {
      onInvite(await call(api.createMember, { body }))
      onClose()
    }),
  )
  return (
    <Dialog onClose={onClose} title="邀请成员">
      <form className="grid gap-4" onSubmit={submit}>
        <Field label="名字" error={form.formState.errors.name?.message}>
          {(props) => <Input {...props} {...form.register('name')} autoFocus />}
        </Field>
        <Field label="身份">
          {(props) => (
            <Select {...props} {...form.register('role')}>
              {roleOptions}
            </Select>
          )}
        </Field>
        <DialogActions>
          <Button onClick={onClose}>取消</Button>
          <Button type="submit" variant="primary" disabled={isPending}>
            生成邀请链接
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}

function InviteDialog({ invite, onClose }: { invite: Invite; onClose: () => void }) {
  return (
    <Dialog
      onClose={onClose}
      title="把链接发给同事"
      description={`同事装好 Plume，选「加入已有的主机」，把它粘贴进去；用浏览器打开也可以。只能用一次，${formatDateTime(invite.expiresAt)} 前有效。关掉这个窗口后看不到了，需要时可以再发一个。`}
    >
      {invite.links.length > 1 && (
        <p className="text-[13px] text-muted-foreground">这台主机有几个内网地址，第一个打不开时换下一个。</p>
      )}
      <ul className="grid gap-2">
        {invite.links.map((link) => (
          <li key={link} className="flex gap-2">
            <Input readOnly aria-label="邀请链接" value={link} onFocus={(event) => event.target.select()} />
            <Button
              onClick={() => (copyText(link) ? toast.success('已复制') : toast.error('复制失败，请手动选中复制'))}
            >
              复制
            </Button>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
