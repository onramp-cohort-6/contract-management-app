import { fieldClass } from '@/components/layout-classes'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { DatePicker } from '@/components/date-picker'
import { PactlySelect } from '@/components/pactly-select'
import { contractStatusSchema, type ContractMetadata } from '@/lib/demo-models'

import { formatAccountTags, parseAccountTags } from '../account-tags'

const currencies = ['USD', 'EUR', 'GBP', 'CAD', 'LBP']

export function ContractMetadataFields({
  contract,
  disabled,
  onFieldChange,
  onCurrencyChange,
  errors,
  account = false,
}: {
  contract: ContractMetadata
  disabled: boolean
  onFieldChange: (
    ...field: {
      [Key in keyof ContractMetadata]: [Key, ContractMetadata[Key]]
    }[keyof ContractMetadata]
  ) => void
  onCurrencyChange: (currency: string) => void
  errors?: Partial<Record<keyof ContractMetadata, { message?: string }>>
  account?: boolean
}) {
  const issue = (name: keyof ContractMetadata) =>
    errors?.[name]?.message && (
      <p role="alert" className="text-xs text-destructive">
        {errors[name].message}
      </p>
    )
  return (
    <fieldset
      disabled={disabled}
      className="grid min-w-0 grid-cols-1 gap-5 sm:grid-cols-2 [&>*]:min-w-0"
    >
      <div className={`${fieldClass}`}>
        <Label htmlFor="contract-title">Contract title *</Label>
        <Input
          id="contract-title"
          value={contract.title}
          onChange={(e) => onFieldChange('title', e.target.value)}
          placeholder="e.g. Services Agreement"
          required
        />
        {issue('title')}
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="counterparty">Counterparty *</Label>
        <Input
          id="counterparty"
          value={contract.counterparty}
          onChange={(e) => onFieldChange('counterparty', e.target.value)}
          placeholder="Company or person"
          required
        />
        {issue('counterparty')}
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="contract-status">Status</Label>
        <PactlySelect
          id="contract-status"
          disabled={disabled}
          value={contract.status}
          items={contractStatusSchema.options}
          onValueChange={(status) => onFieldChange('status', status)}
        />
        {issue('status')}
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="tags">Tags</Label>
        <Input
          id="tags"
          {...(account
            ? { defaultValue: formatAccountTags(contract.tags) }
            : { value: contract.tags.join(', ') })}
          onChange={(e) =>
            onFieldChange(
              'tags',
              account
                ? parseAccountTags(e.target.value)
                : e.target.value.split(',').map((x) => x.trimStart()),
            )
          }
          placeholder="Services, Technology"
        />
        {issue('tags')}
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="effective">Effective date</Label>
        <DatePicker
          id="effective"
          disabled={disabled}
          value={contract.effective}
          onChange={(value) => onFieldChange('effective', value)}
        />
        {issue('effective')}
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="expiry">Expiry date</Label>
        <DatePicker
          id="expiry"
          disabled={disabled}
          value={contract.expiry}
          onChange={(value) => onFieldChange('expiry', value)}
        />
        {issue('expiry')}
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="value">Contract value</Label>
        <Input
          id="value"
          value={contract.value}
          onChange={(e) => onFieldChange('value', e.target.value)}
          placeholder="Optional"
        />
        {issue('value')}
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="currency">Currency</Label>
        <PactlySelect
          id="currency"
          disabled={disabled}
          value={contract.currency}
          items={
            account &&
            contract.currency &&
            !currencies.includes(contract.currency)
              ? [...currencies, contract.currency]
              : currencies
          }
          onValueChange={onCurrencyChange}
        />
        {issue('currency')}
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="payment">Payment terms</Label>
        <Textarea
          id="payment"
          rows={2}
          value={contract.payment}
          onChange={(e) => onFieldChange('payment', e.target.value)}
          placeholder="e.g. Net 30 days"
        />
        {issue('payment')}
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="renewal">Renewal clause</Label>
        <Textarea
          id="renewal"
          rows={2}
          value={contract.renewal}
          onChange={(e) => onFieldChange('renewal', e.target.value)}
          placeholder="Optional"
        />
        {issue('renewal')}
      </div>
      <div className={`${fieldClass} col-span-full`}>
        <Label htmlFor="notes">Internal notes</Label>
        <Textarea
          id="notes"
          value={contract.notes}
          onChange={(e) => onFieldChange('notes', e.target.value)}
          placeholder="Add a note for your team..."
        />
        {issue('notes')}
      </div>
    </fieldset>
  )
}
