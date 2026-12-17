import { Suspense } from 'react'
import { ContractDetailSkeleton } from '@/features/contracts/components/contract-detail-skeleton'
import { ContractView } from '@/features/contracts/components/contract-view'

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  return (
    <Suspense fallback={<ContractDetailSkeleton />}>
      <ContractView key={id} id={id} />
    </Suspense>
  )
}
