import {
  LoadingHeading,
  LoadingLayout,
  LoadingTable,
} from '@/components/loading-layout'

export function ContractLibrarySkeleton() {
  return (
    <LoadingLayout label="Loading contract library">
      <LoadingHeading action />
      <LoadingTable columns={5} search />
    </LoadingLayout>
  )
}
