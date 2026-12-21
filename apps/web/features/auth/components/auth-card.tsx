import type { ReactNode } from 'react'
import { Layers } from 'lucide-react'

export function AuthCard({
  title,
  description,
  demo,
  footer,
  children,
}: {
  title: string
  description: string
  demo?: boolean
  footer?: ReactNode
  children: ReactNode
}) {
  return (
    <main className="flex min-h-dvh flex-col bg-background px-4 py-5 sm:px-6 sm:py-8">
      <div className="mx-auto my-auto grid w-full min-w-0 max-w-md gap-5 rounded-2xl border border-border bg-card p-5 shadow-sm [overflow-wrap:anywhere] sm:p-8 [&_form]:grid [&_form]:min-w-0 [&_form]:gap-4 [&_form>[type=submit]]:mt-1 [&_form>[type=submit]]:min-h-11 [&_form>[type=submit]]:w-full [&_[data-slot=input]]:min-h-11 [&_[data-slot=select-trigger]]:min-h-11">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5 text-xl font-bold tracking-tight">
          <span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-primary text-white">
            <Layers size={17} />
          </span>
          pactly
          {demo && (
            <span className="ml-auto rounded-md bg-accent px-2 py-1 text-[10px] font-semibold tracking-wide text-primary">
              Demo workspace
            </span>
          )}
        </div>
        <header className="min-w-0 space-y-1.5">
          <h1>{title}</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        </header>
        {children}
        {footer && (
          <footer className="border-t border-border pt-4 text-center text-[13px] text-muted-foreground">
            {footer}
          </footer>
        )}
      </div>
    </main>
  )
}
