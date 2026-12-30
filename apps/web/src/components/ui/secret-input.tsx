import { ViewIcon, ViewOffSlashIcon } from '@hugeicons/core-free-icons'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/cn.ts'
import { Icon } from './icon.tsx'
import { Input } from './input.tsx'

/** 填密钥的框，平时是圆点，点眼睛看一眼刚才填的。不用 type="password"：浏览器会问要不要记住密码。 */
export function SecretInput({ className, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  const [isShown, setIsShown] = useState(false)
  return (
    <span className={cn('relative block', className)}>
      <Input
        type="text"
        autoComplete="off"
        spellCheck={false}
        className={cn('pr-10', !isShown && '[-webkit-text-security:disc]')}
        {...props}
      />
      <button
        type="button"
        aria-label={isShown ? '遮住密钥' : '显示密钥'}
        onClick={() => setIsShown(!isShown)}
        className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground hover:text-foreground"
      >
        <Icon icon={isShown ? ViewOffSlashIcon : ViewIcon} />
      </button>
    </span>
  )
}
