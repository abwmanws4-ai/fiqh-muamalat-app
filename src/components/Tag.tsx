import type { ReactNode } from 'react'

type Tone = 'ok' | 'wait' | 'off' | 'info'

const tones: Record<Tone, string> = {
  ok: 'bg-secondary-soft text-secondary ring-1 ring-secondary/20',
  wait: 'bg-warning-soft text-ink ring-1 ring-warning',
  off: 'bg-error-soft text-error ring-1 ring-error/20',
  info: 'bg-primary-soft text-primary ring-1 ring-primary/20',
}

export default function Tag({ children, tone }: { children: ReactNode; tone: Tone }) {
  return (
    <span className={'inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ' + tones[tone]}>
      {children}
    </span>
  )
}