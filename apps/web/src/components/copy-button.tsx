import { toast } from 'sonner'
import { copyText } from '@/lib/files.ts'
import { Button } from './ui/button.tsx'
import type { ButtonProps } from './ui/button.tsx'

export const CopyButton = ({ text, children = '复制', ...props }: ButtonProps & { text: string }) => (
  <Button
    onClick={() => (copyText(text) ? toast.success('已复制') : toast.error('复制失败，请手动选中复制'))}
    {...props}
  >
    {children}
  </Button>
)
