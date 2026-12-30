import { HugeiconsIcon } from '@hugeicons/react'
import type { IconSvgElement } from '@hugeicons/react'

interface IconProps {
  icon: IconSvgElement
  size?: number
  stroke?: number
}

export const Icon = ({ icon, size = 16, stroke = 2 }: IconProps) => (
  <HugeiconsIcon icon={icon} size={size} strokeWidth={stroke} aria-hidden />
)
