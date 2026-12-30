import { HelpCircleIcon } from '@hugeicons/core-free-icons'
import * as Primitive from '@radix-ui/react-tooltip'
import type { ReactElement, ReactNode } from 'react'
import { Icon } from './icon.tsx'

interface HintProps {
  /** 没有要说的就只显示里面的东西。 */
  text: ReactNode
  children: ReactElement
}

/** 鼠标停在上面、键盘选中时，旁边出现一句话。 */
export function Hint({ text, children }: HintProps) {
  if (!text) return children
  return (
    <Primitive.Provider delayDuration={300}>
      <Primitive.Root>
        <Primitive.Trigger asChild>{children}</Primitive.Trigger>
        <Primitive.Portal>
          <Primitive.Content
            sideOffset={4}
            collisionPadding={8}
            className="z-50 max-w-xs rounded-md bg-foreground px-3 py-1.5 text-xs leading-relaxed text-background"
          >
            {text}
          </Primitive.Content>
        </Primitive.Portal>
      </Primitive.Root>
    </Primitive.Provider>
  )
}

/** 名字旁边的小问号。 */
export const Help = ({ text }: { text: string }) => (
  <Hint text={text}>
    <button type="button" aria-label={text} className="rounded-full text-muted-foreground hover:text-foreground">
      <Icon icon={HelpCircleIcon} />
    </button>
  </Hint>
)
