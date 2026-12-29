/** 进度条。done 从 0 到 1。 */
export function Progress({ label, done }: { label: string; done: number }) {
  const percent = Math.floor(done * 100)
  return (
    <div className="flex w-full min-w-64 items-center gap-3">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={percent}
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary"
      >
        <div className="h-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      <span className="w-9 text-right text-[13px] text-muted-foreground tabular-nums">{percent}%</span>
    </div>
  )
}
