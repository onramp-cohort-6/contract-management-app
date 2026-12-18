import {
  LoadingHeading,
  LoadingLayout,
  LoadingTable,
} from '@/components/loading-layout'
import { Skeleton } from '@/components/ui/skeleton'

export function TemplatesSkeleton() {
  return (
    <LoadingLayout label="Loading templates">
      <LoadingHeading action />
      <Skeleton className="mb-5 h-24 w-full" />
      <LoadingTable columns={4} search />
    </LoadingLayout>
  )
}
