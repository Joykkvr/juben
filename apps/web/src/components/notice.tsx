import type { ReactNode } from 'react'

/** 整页只说一件事：还没加入、连不上、已删除。 */
export const Notice = ({ title, children }: { title: string; children?: ReactNode }) => (
  <main className="grid h-full place-items-center p-6">
    <div className="grid w-full max-w-sm justify-items-start gap-4 text-sm leading-relaxed">
      <img src="/icon.svg" alt="" className="mb-1 size-12" />
      <h1 className="text-lg font-semibold">{title}</h1>
      {children}
    </div>
  </main>
)
