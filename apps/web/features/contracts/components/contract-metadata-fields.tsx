import { FieldError, fieldErrorProps } from '@/components/field-error'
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
  return (
    <fieldset
      disabled={disabled}
      className="grid min-w-0 grid-cols-1 gap-5 sm:grid-cols-2 [&>*]:min-w-0"
    >
      <div className={`${fieldClass}`}>
        <Label htmlFor="contract-title">Contract title *</Label>
        <Input
          {...fieldErrorProps('contract-title', errors?.title?.message)}
          id="contract-title"
          value={contract.title}
          onChange={(e) => onFieldChange('title', e.target.value)}
          placeholder="e.g. Services Agreement"
          required
        />
        <FieldError id="contract-title" message={errors?.title?.message} />
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="counterparty">Counterparty *</Label>
        <Input
          {...fieldErrorProps('counterparty', errors?.counterparty?.message)}
          id="counterparty"
          value={contract.counterparty}
          onChange={(e) => onFieldChange('counterparty', e.target.value)}
          placeholder="Company or person"
          required
        />
        <FieldError id="counterparty" message={errors?.counterparty?.message} />
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="contract-status">Status</Label>
        <PactlySelect
          {...fieldErrorProps('contract-status', errors?.status?.message)}
          id="contract-status"
          disabled={disabled}
          value={contract.status}
          items={contractStatusSchema.options}
          onValueChange={(status) => onFieldChange('status', status)}
        />
        <FieldError id="contract-status" message={errors?.status?.message} />
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="tags">Tags</Label>
        <Input
          {...fieldErrorProps('tags', errors?.tags?.message)}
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
        <FieldError id="tags" message={errors?.tags?.message} />
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="effective">Effective date</Label>
        <DatePicker
          {...fieldErrorProps('effective', errors?.effective?.message)}
          id="effective"
          disabled={disabled}
          value={contract.effective}
          onChange={(value) => onFieldChange('effective', value)}
        />
        <FieldError id="effective" message={errors?.effective?.message} />
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="expiry">Expiry date</Label>
        <DatePicker
          {...fieldErrorProps('expiry', errors?.expiry?.message)}
          id="expiry"
          disabled={disabled}
          value={contract.expiry}
          onChange={(value) => onFieldChange('expiry', value)}
        />
        <FieldError id="expiry" message={errors?.expiry?.message} />
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="value">Contract value</Label>
        <Input
          {...fieldErrorProps('value', errors?.value?.message)}
          id="value"
          value={contract.value}
          onChange={(e) => onFieldChange('value', e.target.value)}
          placeholder="Optional"
        />
        <FieldError id="value" message={errors?.value?.message} />
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="currency">Currency</Label>
        <PactlySelect
          {...fieldErrorProps('currency', errors?.currency?.message)}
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
        <FieldError id="currency" message={errors?.currency?.message} />
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="payment">Payment terms</Label>
        <Textarea
          {...fieldErrorProps('payment', errors?.payment?.message)}
          id="payment"
          rows={2}
          value={contract.payment}
          onChange={(e) => onFieldChange('payment', e.target.value)}
          placeholder="e.g. Net 30 days"
        />
        <FieldError id="payment" message={errors?.payment?.message} />
      </div>
      <div className={`${fieldClass}`}>
        <Label htmlFor="renewal">Renewal clause</Label>
        <Textarea
          {...fieldErrorProps('renewal', errors?.renewal?.message)}
          id="renewal"
          rows={2}
          value={contract.renewal}
          onChange={(e) => onFieldChange('renewal', e.target.value)}
          placeholder="Optional"
        />
        <FieldError id="renewal" message={errors?.renewal?.message} />
      </div>
      <div className={`${fieldClass} col-span-full`}>
        <Label htmlFor="notes">Internal notes</Label>
        <Textarea
          {...fieldErrorProps('notes', errors?.notes?.message)}
          id="notes"
          value={contract.notes}
          onChange={(e) => onFieldChange('notes', e.target.value)}
          placeholder="Add a note for your team..."
        />
        <FieldError id="notes" message={errors?.notes?.message} />
      </div>
    </fieldset>
  )
}
