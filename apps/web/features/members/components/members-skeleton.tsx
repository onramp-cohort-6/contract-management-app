import {
  LoadingHeading,
  LoadingLayout,
  LoadingTable,
} from '@/components/loading-layout'
import { Skeleton } from '@/components/ui/skeleton'

export function MembersSkeleton() {
  return (
    <LoadingLayout label="Loading members">
      <LoadingHeading action />
      <div className="mb-5 flex gap-5 border-b border-border pb-4">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-24" />
      </div>
      <LoadingTable columns={5} />
    </LoadingLayout>
  )
}
