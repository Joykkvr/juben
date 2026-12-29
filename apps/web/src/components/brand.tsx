/** 字标，和 Atelier 同一款衬线字。只用到五个字母，存成图形就不用带字体；做成镂空，颜色跟着文字走。 */
export const Wordmark = () => (
  <span
    role="img"
    aria-label="Plume"
    className="mr-3 h-5 w-14.5 shrink-0 bg-foreground mask-[url(/wordmark.svg)] mask-contain mask-center mask-no-repeat"
  />
)
