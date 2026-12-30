import { documentText, richTextSchema, type RichText } from '@pactly/contracts'
import type { ContractMetadata } from '@/lib/demo-models'
import { EXTRACTABLE_FIELDS, extractFields } from './extract-fields'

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

// Finds labelled details in the agreement for fields that are still empty.
// Values the user or an earlier save provided are never replaced.
export function missingDetails(
  agreement: unknown,
  current: ContractMetadata,
  currencyIsDefault = false,
): Partial<ContractMetadata> {
  const parsed = richTextSchema.safeParse(agreement)
  if (!parsed.success) return {}
  const found = extractFields(documentText(parsed.data))
  // The API accepts plain positive amounts without separators.
  const value = found.value?.replaceAll(',', '')
  const usable = { ...found, value: value?.startsWith('-') ? undefined : value }
  return Object.fromEntries(
    EXTRACTABLE_FIELDS.filter(
      (key) =>
        usable[key] &&
        (!current[key] ||
          (key === 'currency' && currencyIsDefault && !current.value)),
    ).map((key) => [key, usable[key]]),
  )
}
