'use client'
import { labels } from '@/lib/locale'
import type { Lang } from '@/lib/db'
export default function ErrorView({ reset }: { reset: () => void }) {
  const l = labels((typeof document !== 'undefined' ? document.documentElement.lang : 'en') as Lang)
  return (
    <main>
      <p role="alert">{l.unavailable}</p>
      <button onClick={reset}>E-Classroom ↻</button>
    </main>
  )
}
