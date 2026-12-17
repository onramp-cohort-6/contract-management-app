import { LoadingHeading, LoadingLayout } from '@/components/loading-layout'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

export function ContractDetailSkeleton() {
  return (
    <LoadingLayout label="Loading contract details">
      <Skeleton className="mb-5 h-5 w-32" />
      <LoadingHeading action />
      <div className="mb-5 flex flex-wrap gap-5 border-b border-border pb-4">
        {Array.from({ length: 7 }, (_, index) => (
          <Skeleton key={index} className="h-4 w-16" />
        ))}
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-5">
        <Card className="space-y-4 p-5">
          <Skeleton className="h-5 w-36" />
          <div className="grid grid-cols-2 gap-4">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="h-8 w-full" />
            ))}
          </div>
        </Card>
        <Card className="space-y-4 p-5">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-32 w-full" />
        </Card>
      </div>
    </LoadingLayout>
  )
}
