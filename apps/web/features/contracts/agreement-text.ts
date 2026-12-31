import {
  documentText,
  maxContractRequestBytes,
  richTextSchema,
  type RichText,
} from '@pactly/contracts'
import type { ContractMetadata } from '@/lib/demo-models'
import {
  EXTRACTABLE_FIELDS,
  extractDetails,
  type FieldConflicts,
} from './extract-fields'

const maxParagraphs = 1000

// Turns text read from a PDF into an agreement that can be edited. PDFs do not
// mark paragraphs, so each line becomes one. Very long documents group lines
// to stay within the number of paragraphs an agreement can hold.
export function agreementFromPages(pages: { text: string }[]): RichText {
  const lines = pages
    .flatMap(({ text }) => text.split('\n'))
    .map((line) => line.trim())
    .filter(Boolean)
  const size = Math.ceil(lines.length / maxParagraphs) || 1
  const content: RichText['content'] = []
  for (let start = 0; start < lines.length; start += size)
    content.push({
      type: 'paragraph',
      content: lines
        .slice(start, start + size)
        .flatMap((text, index) => [
          ...(index ? [{ type: 'hardBreak' as const }] : []),
          { type: 'text' as const, text },
        ]),
    })
  return { type: 'doc', content }
}

// Explains why text from a PDF could not be saved, before it is used. Contract
// details share the request, so space is kept for them.
export function agreementIssue(agreement: RichText) {
  const bytes = new TextEncoder().encode(JSON.stringify(agreement)).byteLength
  return bytes <= maxContractRequestBytes - 100 * 1024 &&
    richTextSchema.safeParse(agreement).success
    ? ''
    : 'The text of this PDF is too large to save as an agreement. Upload a shorter PDF.'
}

// Finds labelled details in the agreement for fields that are still empty.
// Values the user or an earlier save provided are never replaced. Details that
// contradict each other are reported instead of filled.
export function missingDetails(
  agreement: unknown,
  current: ContractMetadata,
  currencyIsDefault = false,
): { found: Partial<ContractMetadata>; conflicts: FieldConflicts } {
  const parsed = richTextSchema.safeParse(agreement)
  if (!parsed.success) return { found: {}, conflicts: {} }
  const { fields, conflicts } = extractDetails(documentText(parsed.data), true)
  // The API accepts plain positive amounts without separators.
  const value = fields.value?.replaceAll(',', '')
  const usable = {
    ...fields,
    value: value?.startsWith('-') ? undefined : value,
  }
  const isMissing = (key: keyof ContractMetadata) =>
    !current[key] || (key === 'currency' && currencyIsDefault && !current.value)
  const pick = <T extends object>(source: T) =>
    Object.fromEntries(
      EXTRACTABLE_FIELDS.filter(
        (key) => source[key as keyof T] && isMissing(key),
      ).map((key) => [key, source[key as keyof T]]),
    )
  const found: Partial<ContractMetadata> = pick(usable)
  const open: FieldConflicts = { ...conflicts }
  if (
    found.value &&
    fields.currency &&
    current.currency &&
    !isMissing('currency') &&
    current.currency !== fields.currency
  ) {
    open.currency = [current.currency, fields.currency]
    open.value = [found.value]
    delete found.value
  }
  // A date from the text can also contradict one that is already entered.
  const { effective, expiry } = { ...current, ...fields }
  if (effective && expiry && effective > expiry)
    for (const key of ['effective', 'expiry'] as const)
      if (fields[key]) {
        open[key] = [fields[key]]
        delete found[key]
      }
  return { found, conflicts: open }
}
