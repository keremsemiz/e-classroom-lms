import type { Metadata } from 'next'
import { current } from '@/lib/auth'
import { cookies } from 'next/headers'
import { language } from '@/lib/db'
import '@fontsource-variable/dm-sans'
import './globals.css'
export const metadata: Metadata = {
  title: 'E-Classroom · SMZ Education',
  robots: { index: false, follow: false },
}
async function anonymousLanguageInternal() {
  return language.catch('en').parse((await cookies()).get('language')?.value)
}
export default async function Layout({ children }: { children: React.ReactNode }) {
  const u = await current()
  return (
    <html
      lang={u?.language || (await anonymousLanguageInternal())}
      className={[u?.large ? 'large' : '', u?.contrast ? 'contrast' : '', u?.quiet ? 'quiet' : ''].join(
        ' ',
      )}
    >
      <body>{children}</body>
    </html>
  )
}
