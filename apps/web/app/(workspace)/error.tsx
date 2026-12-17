'use client'
import { emptyClass } from '@/components/layout-classes'

import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

export default function WorkspaceRouteError({ reset }: { reset: () => void }) {
  return (
    <Card>
      <div className={`${emptyClass}`} role="alert">
        <AlertTriangle aria-hidden="true" />
        <strong>Could not open this page</strong>
        <p>Try loading the page again.</p>
        <Button onClick={reset}>Try again</Button>
      </div>
    </Card>
  )
}
