import type { ElementType, ReactNode } from 'react'

interface NoticeProps {
  title: string
  /** 放在弹窗里时，标题要用弹窗的。 */
  Title?: ElementType
  children?: ReactNode
}

/** 整页只说一件事：还没加入、连不上、已删除。 */
export const Notice = ({ title, Title = 'h1', children }: NoticeProps) => (
  <main className="grid h-full place-items-center p-6">
    <div className="grid w-full max-w-sm justify-items-start gap-4 text-sm leading-relaxed">
      <img src="/icon.svg" alt="" className="mb-1 size-12" />
      <Title className="text-lg font-semibold">{title}</Title>
      {children}
    </div>
  </main>
)
