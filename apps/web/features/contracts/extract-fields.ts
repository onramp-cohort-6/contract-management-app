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
// Match explicit fields in pasted text without inferring missing values.
export function extractFields(text: string): ExtractedFields {
  const lines = text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  const field = (pattern: RegExp) =>
    lines.map((line) => line.match(pattern)?.[1]?.trim()).find(Boolean)
  const result: ExtractedFields = {}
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
  const effective = field(
    /^(?:effective|start) date\s*:\s*(\d{4}-\d{2}-\d{2})\b/i,
  )
  const expiry = field(
    /^(?:expiry|expiration|end) date\s*:\s*(\d{4}-\d{2}-\d{2})\b/i,
  )
  const amount = field(/^(?:contract value|total value|amount)\s*:\s*(.+)$/i)
  const [, sign, prefix, digits, suffix] =
    amount?.match(
      /^(-)?\s*(USD|EUR|GBP|CAD|LBP|\$|€|£)?\s*(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*(USD|EUR|GBP|CAD|LBP|\$|€|£)?$/i,
    ) ?? []
  const value =
    digits && !(sign && digits.startsWith('-'))
      ? `${sign ?? ''}${digits}`
      : undefined
  const tokens = value ? [prefix, suffix].filter(Boolean) : []
  const amountCodes = value
    ? tokens.filter((token) => /^(USD|EUR|GBP|CAD|LBP)$/i.test(token))
    : (amount?.match(/\b(USD|EUR|GBP|CAD|LBP)\b/gi) ?? [])
  const codes = new Set(amountCodes.map((code) => code.toUpperCase()))
  const symbols = new Set(
    tokens.filter((token) => token === '€' || token === '£' || token === '$'),
  )
  const symbol = symbols.size === 1 ? [...symbols][0] : undefined
  const symbolCurrency =
    symbol === '€' ? 'EUR' : symbol === '£' ? 'GBP' : undefined
  const currency =
    field(/^currency\s*:\s*(USD|EUR|GBP|CAD|LBP)\b/i) ||
    (codes.size === 1
      ? [...codes][0]
      : codes.size === 0
        ? symbolCurrency
        : undefined)
  const payment = field(/^payment terms?\s*:\s*(.+)$/i)
  const renewal = field(/^renewal(?: terms?| clause)?\s*:\s*(.+)$/i)
  if (title) result.title = title
  if (counterparty) result.counterparty = counterparty
  if (effective && validDate(effective)) result.effective = effective
  if (expiry && validDate(expiry)) result.expiry = expiry
  if (value) result.value = value
  if (currency) result.currency = currency.toUpperCase()
  if (payment) result.payment = payment
  if (renewal) result.renewal = renewal
  return result
}
export const SAMPLE_TEXT = `Contract title: Software Services Agreement\nCounterparty: Cedar Digital\nEffective date: 2027-01-01\nExpiry date: 2027-12-31\nContract value: 150000000 LBP\nPayment terms: Net 30 days after receipt of invoice.\nRenewal terms: Renewal requires written agreement by both parties.`
