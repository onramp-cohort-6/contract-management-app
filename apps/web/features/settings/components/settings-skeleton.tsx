import { LoadingHeading, LoadingLayout } from '@/components/loading-layout'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

export function SettingsSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1100px]">
      <LoadingLayout label="Loading settings">
        <LoadingHeading />
        <div className="mb-5 flex gap-5 border-b border-border pb-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-24" />
        </div>
        <Card>
          <div className="space-y-2 border-b border-border px-5 py-6 sm:px-7">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-4 w-full max-w-72" />
          </div>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] [overflow-wrap:anywhere] [&>*]:min-w-0 @min-[720px]/workspace:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] @min-[720px]/workspace:gap-9 gap-6 px-5 py-6 sm:px-7">
            <Skeleton className="h-12 w-52 max-w-full" />
            <div className="grid gap-5">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          </div>
        </Card>
      </LoadingLayout>
    </div>
  )
}
