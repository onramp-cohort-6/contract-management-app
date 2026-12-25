'use client'
import {
  modalBodyClass,
  fieldClass,
  modalFooterClass,
} from '@/components/layout-classes'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Modal } from '@/components/modal'
import { PactlySelect } from '@/components/pactly-select'
import type { Template } from '@/lib/demo-models'
export function TemplateComparisonDialog({
  template,
  contracts,
  onClose,
  onSelect,
}: {
  template: Template
  contracts: { id: string; title: string; counterparty: string }[]
  onClose: () => void
  onSelect: (id: string) => void
}) {
  const [target, setTarget] = useState('')
  return (
    <Modal
      title="Compare with a contract"
      description={`Choose a contract to compare with ${template.name}.`}
      onClose={onClose}
    >
      <div className={`${modalBodyClass}`}>
        <div className={`${fieldClass}`}>
          <Label htmlFor="choose-contract">Contract</Label>
          <PactlySelect
            id="choose-contract"
            value={target}
            disabled={!contracts.length}
            onValueChange={setTarget}
            items={[
              { value: '', label: 'Select a contract' },
              ...contracts.map((contract) => ({
                value: contract.id,
                label: `${contract.title} — ${contract.counterparty}`,
              })),
            ]}
          />
          {!contracts.length && (
            <p className="text-xs text-muted-foreground">
              No contracts are available in this workspace.
            </p>
          )}
        </div>
      </div>
      <div className={`${modalFooterClass}`}>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={!contracts.some((contract) => contract.id === target)}
          onClick={() => onSelect(target)}
        >
          Open comparison
        </Button>
      </div>
    </Modal>
  )
}
