/** 羽毛和字标，字标和 Atelier 同一款衬线字。都是镂空的图形，颜色跟着文字走，也不用带字体。 */
export const Brand = () => (
  <span
    role="img"
    aria-label="Plume"
    className="flex items-center gap-2 *:bg-current *:mask-contain *:mask-center *:mask-no-repeat"
  >
    <span className="size-6 mask-[url(/mark.svg)]" />
    <span className="h-4.5 w-13.25 mask-[url(/wordmark.svg)]" />
  </span>
)
