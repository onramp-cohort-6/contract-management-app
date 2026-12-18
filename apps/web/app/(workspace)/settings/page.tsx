import { Suspense } from 'react'
import { SettingsSkeleton } from '@/features/settings/components/settings-skeleton'
import { SettingsView } from '@/features/settings/components/settings-view'

export default function Page() {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <SettingsView />
    </Suspense>
  )
}
