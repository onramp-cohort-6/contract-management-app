import { Suspense } from 'react'
import { ContractLibrarySkeleton } from '@/features/contracts/components/contract-library-skeleton'
import { ContractLibrary } from '@/features/contracts/components/contract-library'

export default function Page() {
  return (
    <Suspense fallback={<ContractLibrarySkeleton />}>
      <ContractLibrary />
    </Suspense>
  )
}
