import * as Primitive from '@radix-ui/react-dropdown-menu'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'

const surface = 'z-50 max-h-[70vh] min-w-40 overflow-auto rounded-lg border bg-card p-1 text-[13px] shadow-float'
const row =
  'flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 outline-none select-none data-highlighted:bg-secondary data-disabled:pointer-events-none data-disabled:opacity-45'

interface MenuProps {
  /** 点它打开菜单。 */
  trigger?: ReactNode
  /** 没有 trigger 时，菜单直接打开并贴着这个元素，用在编辑器里的按钮上。 */
  anchor?: HTMLElement | undefined
  onClose?: () => void
  children: ReactNode
}

export function Menu({ trigger, anchor, onClose, children }: MenuProps) {
  const box = anchor?.getBoundingClientRect()
  return (
    <Primitive.Root {...(anchor ? { open: true } : {})} onOpenChange={(open) => !open && onClose?.()} modal={false}>
      <Primitive.Trigger asChild>
        {trigger ?? (
          <span
            aria-hidden
            style={{
              position: 'fixed',
              left: box?.left,
              top: box?.top,
              width: box?.width,
              height: box?.height,
              pointerEvents: 'none',
            }}
          />
        )}
      </Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className={surface}
          onCloseAutoFocus={(event) => {
            // 选的那一项已经把焦点放到别处了，比如评论框，就不还给按钮。
            if (document.activeElement !== document.body) event.preventDefault()
          }}
        >
          {children}
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  )
}

export const MenuItem = ({
  className,
  danger,
  ...props
}: ComponentProps<typeof Primitive.Item> & { danger?: boolean }) => (
  <Primitive.Item className={cn(row, danger && 'text-destructive', className)} {...props} />
)

export const MenuCheck = ({ children, ...props }: ComponentProps<typeof Primitive.CheckboxItem>) => (
  // 勾选后不关菜单，方便一次开关好几项。
  <Primitive.CheckboxItem className={cn(row, 'pl-7')} onSelect={(event) => event.preventDefault()} {...props}>
    <Primitive.ItemIndicator className="absolute left-3">✓</Primitive.ItemIndicator>
    {children}
  </Primitive.CheckboxItem>
)

export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <Primitive.Label className="px-2.5 py-1.5 text-xs text-muted-foreground">{children}</Primitive.Label>
)

export const MenuSeparator = () => <Primitive.Separator className="my-1 border-t" />

export const SubMenu = ({ label, children }: { label: string; children: ReactNode }) => (
  <Primitive.Sub>
    <Primitive.SubTrigger className={cn(row, 'justify-between')}>
      {label}
      <span aria-hidden>›</span>
    </Primitive.SubTrigger>
    <Primitive.Portal>
      <Primitive.SubContent sideOffset={4} collisionPadding={8} className={surface}>
        {children}
      </Primitive.SubContent>
    </Primitive.Portal>
  </Primitive.Sub>
)
