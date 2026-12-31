import type { Contract } from '@/lib/demo-data'
import { validDate } from '@/features/contracts/contract-query'

export const EXTRACTABLE_FIELDS = [
  'title',
  'counterparty',
  'effective',
  'expiry',
  'value',
  'currency',
  'payment',
  'renewal',
] as const

export type ExtractedFields = Partial<
  Pick<Contract, (typeof EXTRACTABLE_FIELDS)[number]>
>
// Contradicting values found for a field, as written in the text.
export type FieldConflicts = Partial<
  Record<(typeof EXTRACTABLE_FIELDS)[number], string[]>
>

const conflictLabels: Record<keyof FieldConflicts & string, string> = {
  title: 'Contract title',
  counterparty: 'Counterparty',
  effective: 'Effective date',
  expiry: 'Expiry date',
  value: 'Contract value',
  currency: 'Currency',
  payment: 'Payment terms',
  renewal: 'Renewal terms',
}

export function conflictMessage(
  conflicts: FieldConflicts,
  reviewExisting = false,
) {
  const fields = EXTRACTABLE_FIELDS.flatMap((key) => {
    const values = conflicts[key]
    if (!values?.length) return []
    const shown = values
      .slice(0, 3)
      .map((value) => (value.length > 40 ? value.slice(0, 40) + '…' : value))
    if (values.length > 3) shown.push('…')
    return `${conflictLabels[key]} (${shown.join(' / ')})`
  })
  if (reviewExisting && fields.length)
    return `The agreement has conflicting values: ${fields.join(', ')}. Review any previously filled details and enter the correct values.`
  return fields.length
    ? `The agreement has conflicting values, so these were not filled in: ${fields.join(', ')}. Check the agreement and enter the correct ones.`
    : ''
}

// Accepts a detail only if every mention of it agrees. A mention that cannot be
// read counts as different when it holds a number.
function agreed(
  mentions: string[],
  read: (mention: string) => string | undefined,
) {
  const values = new Map<string, string>()
  for (const mention of mentions) {
    const value = read(mention)
    const key = value ?? (/\d/.test(mention) ? 'unread ' + mention : undefined)
    if (key && !values.has(key)) values.set(key, mention)
  }
  return values.size > 1
    ? { conflict: [...values.values()] }
    : { value: mentions.map(read).find(Boolean) }
}

function readDate(mention: string) {
  const date = mention.match(/^\d{4}-\d{2}-\d{2}\b/)?.[0]
  return date && validDate(date) ? date : undefined
}

function readAmount(amount: string, reviewAgreement: boolean) {
  const [, sign, prefix, digits, suffix] =
    amount.match(
      /^(-)?\s*([A-Z]{3}|\$|€|£)?\s*(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,4})?)\s*([A-Z]{3}|\$|€|£)?$/i,
    ) ?? []
  const value =
    digits &&
    (reviewAgreement ||
      [prefix, suffix].every(
        (token) => !token || /^(USD|EUR|GBP|CAD|LBP|\$|€|£)$/i.test(token),
      )) &&
    (reviewAgreement || (digits.split('.')[1]?.length ?? 0) <= 2) &&
    !(sign && digits.startsWith('-'))
      ? `${sign ?? ''}${digits}`
      : undefined
  const tokens = value ? [prefix, suffix].filter(Boolean) : []
  const amountCodes = value
    ? tokens.filter((token) => /^[A-Z]{3}$/i.test(token))
    : (amount.match(/\b(USD|EUR|GBP|CAD|LBP)\b/gi) ?? [])
  const codes = new Set(amountCodes.map((code) => code.toUpperCase()))
  const symbols = new Set(
    tokens.filter((token) => token === '€' || token === '£' || token === '$'),
  )
  const symbol = symbols.size === 1 ? [...symbols][0] : undefined
  const symbolCurrency =
    symbol === '€' ? 'EUR' : symbol === '£' ? 'GBP' : undefined
  const currency =
    codes.size === 1
      ? [...codes][0]
      : codes.size === 0
        ? symbolCurrency
        : undefined
  return { value, currency, tokens }
}

export const extractFields = (text: string) => extractDetails(text).fields

// Match explicit fields in pasted text without inferring missing values.
export function extractDetails(
  text: string,
  reviewAgreement = false,
): {
  fields: ExtractedFields
  conflicts: FieldConflicts
} {
  const lines = text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  const mentions = (pattern: RegExp) =>
    lines.flatMap((line) => line.match(pattern)?.[1]?.trim() ?? [])
  const field = (pattern: RegExp) => mentions(pattern)[0]
  const result: ExtractedFields = {}
  const conflicts: FieldConflicts = {}
  const title =
    field(/^(?:contract title|agreement title|title)\s*:\s*(.+)$/i) ||
    (lines[0] &&
    /\b(agreement|contract|lease|nda)\b/i.test(lines[0]) &&
    lines[0].length < 100 &&
    !lines[0].includes(':') &&
    !/[.!?]$/.test(lines[0])
      ? lines[0]
      : undefined)
  const counterparty =
    field(/^(?:counterparty|client|vendor)\s*:\s*(.+)$/i) ||
    text.match(/entered into by and between (.+?) and the organization/i)?.[1]
  const dates = (pattern: RegExp) => {
    const labels = mentions(pattern)
    const result = agreed(labels, readDate)
    if (!reviewAgreement) return result
    const ambiguous = labels.some(
      (label) =>
        /\d/.test(label) &&
        (!readDate(label) || !/^\d{4}-\d{2}-\d{2}$/.test(label)),
    )
    return ambiguous ? { conflict: labels } : result
  }
  const effective = dates(/^(?:effective|start) date\s*:\s*(.+)$/i)
  const expiry = dates(/^(?:expiry|expiration|end) date\s*:\s*(.+)$/i)
  const amounts = [
    ...new Set(mentions(/^(?:contract value|total value|amount)\s*:\s*(.+)$/i)),
  ]
  const parsed = new Map(
    amounts.map((amount) => [amount, readAmount(amount, reviewAgreement)]),
  )
  // The same amount can be written with or without separators and decimals.
  const same = agreed(amounts, (amount) => {
    const value = parsed.get(amount)?.value
    if (!value) return
    const [whole, fraction = ''] = value
      .replaceAll(',', '')
      .replace(/^-/, '')
      .split('.')
    const integer = whole.replace(/^0+(?=\d)/, '')
    const decimals = fraction.replace(/0+$/, '')
    const sign =
      value.startsWith('-') && (integer !== '0' || decimals) ? '-' : ''
    return `${sign}${integer}.${decimals}`
  })
  const value = {
    conflict: same.conflict,
    value: amounts.map((amount) => parsed.get(amount)?.value).find(Boolean),
  }
  const amountCurrencies = new Set(
    amounts.flatMap((amount) => parsed.get(amount)?.currency ?? []),
  )
  const declared = mentions(/^currency\s*:\s*(.*)$/i)
  const currency = agreed(
    reviewAgreement
      ? declared
      : mentions(/^currency\s*:\s*(USD|EUR|GBP|CAD|LBP)\b/i),
    (code) => (/^[A-Z]{3}$/i.test(code) ? code.toUpperCase() : undefined),
  )
  if (reviewAgreement) {
    // Keep both tokens, including codes directly beside digits. For an
    // unreadable amount retain the existing checks for standalone codes.
    const evidence = amounts.flatMap((amount) => {
      const tokens = parsed.get(amount)?.tokens
      return tokens?.length
        ? tokens
        : (amount.match(/\b[A-Z]{3}\b|[\u20ac\u00a3$]/gi) ?? [])
    })
    const currencies = new Set(
      [...declared, ...evidence]
        .filter((token) => /^[A-Z]{3}$/i.test(token))
        .map((code) => code.toUpperCase()),
    )
    const symbols = new Set(
      evidence.filter((token) => /^[\u20ac\u00a3$]$/.test(token)),
    )
    if (symbols.has('€')) currencies.add('EUR')
    if (symbols.has('£')) currencies.add('GBP')
    const unreadable = declared.some((code) => !/^[A-Z]{3}$/i.test(code))
    if (
      unreadable ||
      currencies.size > 1 ||
      symbols.size > 1 ||
      (symbols.has('$') && (currencies.has('EUR') || currencies.has('GBP')))
    ) {
      conflicts.currency = unreadable ? declared : [...currencies, ...symbols]
      if (amounts.length) conflicts.value = amounts
    }
  }
  const payment = field(/^payment terms?\s*:\s*(.+)$/i)
  const renewal = field(/^renewal(?: terms?| clause)?\s*:\s*(.+)$/i)
  if (title) result.title = title
  if (counterparty) result.counterparty = counterparty
  if (effective.conflict) conflicts.effective = effective.conflict
  if (expiry.conflict) conflicts.expiry = expiry.conflict
  if (effective.value && expiry.value && effective.value > expiry.value) {
    conflicts.effective = [effective.value]
    conflicts.expiry = [expiry.value]
  } else {
    if (effective.value) result.effective = effective.value
    if (expiry.value) result.expiry = expiry.value
  }
  // An amount is only certain together with its currency.
  if (conflicts.value || value.conflict || amountCurrencies.size > 1)
    conflicts.value = amounts
  else if (currency.conflict && value.value) conflicts.value = [value.value]
  else if (value.value) result.value = value.value
  if (currency.conflict && !conflicts.currency)
    conflicts.currency = currency.conflict
  else if (!conflicts.currency && currency.value)
    result.currency = currency.value
  else if (!conflicts.currency && amountCurrencies.size === 1)
    result.currency = [...amountCurrencies][0]
  if (payment) result.payment = payment
  if (renewal) result.renewal = renewal
  return { fields: result, conflicts }
}
export const SAMPLE_TEXT = `Contract title: Software Services Agreement\nCounterparty: Cedar Digital\nEffective date: 2027-01-01\nExpiry date: 2027-12-31\nContract value: 150000000 LBP\nPayment terms: Net 30 days after receipt of invoice.\nRenewal terms: Renewal requires written agreement by both parties.`
