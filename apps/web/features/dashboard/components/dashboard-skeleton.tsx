import { LoadingHeading, LoadingLayout } from '@/components/loading-layout'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import {
  dashboardClass,
  metricsClass,
  sectionsClass,
} from './dashboard-classes'

export function DashboardSkeleton() {
  return (
    <LoadingLayout label="Loading dashboard">
      <div className={dashboardClass}>
        <LoadingHeading action />
        <div className={metricsClass}>
          {Array.from({ length: 4 }, (_, index) => (
            <Card key={index} className="grid gap-3 p-5">
              <Skeleton className="h-4 w-28 max-w-full" />
              <Skeleton className="h-8 w-12" />
              <Skeleton className="h-3 w-36 max-w-full" />
            </Card>
          ))}
        </div>
        <div className={sectionsClass}>
          <Card className="space-y-4 p-5">
            <Skeleton className="h-5 w-40" />
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </Card>
          <Card className="space-y-4 p-5">
            <Skeleton className="h-5 w-40" />
            <div className="flex flex-wrap items-center gap-5">
              <Skeleton className="size-28 rounded-full" />
              <div className="grid gap-2">
                {Array.from({ length: 4 }, (_, index) => (
                  <Skeleton key={index} className="h-4 w-28" />
                ))}
              </div>
            </div>
          </Card>
        </div>
      </div>
    </LoadingLayout>
  )
}
