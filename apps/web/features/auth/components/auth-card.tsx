import type { ReactNode } from 'react'
import { Layers } from 'lucide-react'

export function AuthCard({
  title,
  description,
  demo,
  children,
}: {
  title: string
  description: string
  demo?: boolean
  children: ReactNode
}) {
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-8">
      <div className="w-full max-w-[440px] rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8 [&_form>.button]:mt-5 [&_form>.button]:w-full [&_.field]:mt-4">
        <div className="mb-[30px] flex shrink-0 items-center gap-2.5 text-xl font-bold tracking-tight">
          <span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-primary text-white">
            <Layers size={17} />
          </span>
          pactly
          {demo && (
            <span className="ml-auto text-[10px] font-semibold tracking-wide text-muted-foreground">
              DEMO WORKSPACE
            </span>
          )}
        </div>
        <h1>{title}</h1>
        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
          {description}
        </p>
        {children}
      </div>
    </main>
  )
}
