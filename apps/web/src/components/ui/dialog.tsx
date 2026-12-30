import { Cancel01Icon } from '@hugeicons/core-free-icons'
import * as Primitive from '@radix-ui/react-dialog'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'
import { focusedElement, giveBack } from '@/lib/focus.ts'
import { Button } from './button.tsx'
import { Icon } from './icon.tsx'

interface DialogProps {
  onClose: () => void
  /** 里面填过东西了：不小心点到外面时不关，要关就按 Esc 或者点「取消」。 */
  isFilled?: boolean
  title: ReactNode
  description?: ReactNode
  className?: string
  children?: ReactNode
}

/** 放到页面上就是打开的，要关掉就拿走。 */
export function Dialog({ onClose, isFilled, title, description, className, children }: DialogProps) {
  const [opener] = useState(focusedElement)
  return (
    <Primitive.Root open onOpenChange={(next) => !next && onClose()}>
      <Primitive.Portal>
        <Primitive.Overlay className="fixed inset-0 z-50 bg-scrim data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Primitive.Content
          onInteractOutside={(event) => {
            // 点提示条不是要关掉弹窗。
            const isToast = event.target instanceof Element && event.target.closest('[data-sonner-toaster]')
            if (isFilled || isToast) event.preventDefault()
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            giveBack(opener)
          }}
          className={cn(
            'fixed top-1/2 left-1/2 z-50 grid max-h-[85vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-4 overflow-auto rounded-lg border bg-card p-5 shadow-float outline-none',
            className,
          )}
        >
          <div className="grid gap-1.5 pr-8">
            <Primitive.Title className="text-base font-semibold">{title}</Primitive.Title>
            {description && (
              <Primitive.Description asChild>
                <div className="text-[13px] leading-relaxed text-muted-foreground">{description}</div>
              </Primitive.Description>
            )}
          </div>
          {children}
          <Primitive.Close asChild>
            <Button variant="ghost" size="icon" aria-label="关闭" className="absolute top-3 right-3">
              <Icon icon={Cancel01Icon} />
            </Button>
          </Primitive.Close>
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  )
}

export const DialogActions = ({ children }: { children: ReactNode }) => (
  <div className="flex justify-end gap-2">{children}</div>
)
