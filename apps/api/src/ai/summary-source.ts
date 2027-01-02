import { prepareAgreementSource, verifyQuotation } from './source.js'
import { AIError } from './errors.js'
import type { AISummaryResult } from '@pactly/contracts'

// Keep qualifications with the clause they modify, including qualifications on
// a new editor line. Long paragraphs may contain several independent sentences.
const continuation =
  /^(?:unless|except(?:ion[s]?)?|provided|subject to|however|notwithstanding|if|only if|on condition|for clarity|in (?:each|either|the) (?:case|event)|this (?:obligation|right|payment|limit|does not apply|applies only)|the foregoing|and|or)\b/i
export const heading =
  /^(?:\d+(?:\.\d+)*[.)]?[ \t]+)?(?:parties|term|payment(?: terms)?|fees|renewal|termination|liability|effective date|expiry date|scope(?: of (?:work|services))?|services|maintenance|rights|premises|confidentiality)[ \t]*[:.]?$/i
// A short numbered title is a boundary even when it has no known topic.
// Keep the original range for context and never infer a topic from it alone.
const numberedTitle = /^\d+(?:\.\d+)*[.)]?[ \t]+[\p{L}][\p{L} &/-]{0,68}:?$/u
export function isHeading(line: string) {
  return heading.test(line) || numberedTitle.test(line)
}
const scopeHeading =
  /^(?:\d+(?:\.\d+)*[.)]?[ \t]+)?(?:scope(?: of (?:work|services))?(?: (?:and|&) responsibilities)?|responsibilities|services|maintenance(?: (?:and|&) repairs)?|rights|(?:leased )?premises)[ \t]*[:.]?$/i

export function clauseBody(text: string) {
  const line = text.indexOf('\n')
  return line >= 0 && isHeading(text.slice(0, line).trim())
    ? text.slice(line + 1).trimStart()
    : text
}

// A scope heading must be part of the verified excerpt that opens a run
// of duties. Only consecutive obligations can share that context.
export function hasScopeDuty(text: string, followsDuty: boolean) {
  const line = text.indexOf('\n')
  const headed = line >= 0 && scopeHeading.test(text.slice(0, line))
  if (!headed && !followsDuty) return false
  const duty = headed ? text.slice(line + 1).trim() : text
  if (
    /^(?:any |the )?additional (?:work|services) [^.!?\n]*?\b(?:shall |must )?require(?:s)? prior written approval\b/i.test(
      duty,
    )
  )
    return true
  if (
    /\b(?:shall|must) be used (?:exclusively |only )?for\s+\p{L}/iu.test(duty)
  )
    return true
  return /^(?:the )?[\p{L}][\p{L}\p{N} &'’.-]{0,70}\s+(?:(?:is|are) responsible for\s+|(?:shall|must|agrees to|undertakes to|grants?)\s+(?:be responsible for\s+|(?!not\b|be\b|agree\b|determine\b)))\p{L}[\p{L}-]*,?\s+[\p{L}\p{N}]/iu.test(
    duty,
  )
}
// Strip a single list marker for qualification checks only.
const clauseLabel =
  /^(?:[•*-]|[a-z]\.|(?:[a-z]|[ivxlcdm]+|\d+)\)|\d+(?:\.\d+)*\.?|(?:\d+(?:\.\d+)*)?(?:\((?:[a-z]|[ivxlcdm]+|\d+)\))+)\s+/i
const nextBoundary = /\n+|(?<=[.!?])[ \t]+(?=[A-Z])/g
const linkedTerms = [
  [
    /\b(?:cap|liability|damages|liable)\b/i,
    /^(?:this|the|that) (?:cap|limit|limitation|liability|exclusion)\b/i,
  ],
  [
    /\b(?:pay\w*|fees?|remit|invoice|price|amount)\b/i,
    /^(?:this|the|that) (?:amount|fee|price|rate|payment|charge|sum) (?:is|will|shall|may|does|applies|excludes|includes)\b(?!\s+(?:[A-Z]{3}\s*|[$€£¥])\d)/i,
  ],
  [
    /\b(?:renew\w*|extension|successive)\b/i,
    /^(?:(?:a|the|either party may) )?(?:written )?(?:opt[- ]out|notice of non-renewal|non-renewal notice)\b/i,
  ],
  [
    /\b(?:terminat\w*|notice|cancel\w*)\b/i,
    /^(?:this|the|that) (?:right|notice|period)\b/i,
  ],
]

type Segment = ReturnType<typeof prepareAgreementSource>['segments'][number]
type Section = { title: string; startOffset: number; endOffset: number }

export function summarySource(documentVersionId: string, text: string) {
  const clauses: { text: string; segments: Segment[]; section?: Section }[] = []
  const segments: Segment[] = []
  let section: Section | undefined
  let start = 0

  function append(end: number) {
    const clause = text.slice(start, end)
    if (clause.trim()) {
      const title = clause.trimStart().split(/\r?\n/, 1)[0].trim()
      if (isHeading(title)) {
        const startOffset = start + clause.indexOf(title)
        section = { title, startOffset, endOffset: startOffset + title.length }
      }
      const parts = prepareAgreementSource(documentVersionId, clause, 900)
      const group = parts.segments.map((segment) => {
        const item = {
          ...segment,
          id: `s-${segments.length + 1}`,
          startOffset: segment.startOffset + start,
          endOffset: segment.endOffset + start,
        }
        segments.push(item)
        return item
      })
      clauses.push({ text: clause, segments: group, section })
    }
    start = end
  }

  for (const match of text.matchAll(nextBoundary)) {
    const end = match.index + match[0].length
    const before = text.slice(start, match.index).trim()
    const next = text.slice(end, end + 120).trimStart()
    const nextLine = next.split('\n')[0].trim()
    const following = next.replace(clauseLabel, '')
    // A numbered heading or clause starts with a label, not a sentence.
    if (!match[0].includes('\n') && /^(?:[a-z]|\d+(?:\.\d+)*)\.$/i.test(before))
      continue
    if (
      !before ||
      (isHeading(before) && !isHeading(nextLine)) ||
      continuation.test(following) ||
      linkedTerms.some(
        ([subject, qualifier]) =>
          subject.test(before) && qualifier.test(following),
      )
    )
      continue
    // A short abbreviation or dot in a numbered label is not a clause end.
    if (
      !match[0].includes('\n') &&
      /\b(?:[A-Z]|Mr|Ms|Dr|Inc|Ltd|No|Art|Sec)\.$/.test(before)
    )
      continue
    append(end)
  }
  append(text.length)
  return { source: { documentVersionId, text, segments }, clauses }
}

function clauseCitations(
  source: ReturnType<typeof summarySource>['source'],
  segments: readonly Segment[],
) {
  const citations = []
  for (const segment of segments) {
    if (!segment.text.trim()) continue
    // Verify the full fragment. A model-selected substring could conceal an
    // exception or a currency or party qualifier in the same clause.
    const citation = verifyQuotation(source, {
      segmentId: segment.id,
      quote: segment.text,
    })
    if (!citation) throw new AIError('invalid_output')
    citations.push(citation)
  }
  if (!citations.length || citations.length > 4)
    throw new AIError('context_limit')
  return citations
}

type Source = ReturnType<typeof summarySource>
export function extractClaim(
  source: Source['source'],
  clauses: Source['clauses'],
) {
  const text = clauses[0].text.trim()
  if (text.length > 1000) throw new AIError('context_limit')
  return {
    text,
    citations: clauses.flatMap((clause) =>
      clauseCitations(source, clause.segments),
    ),
  }
}

// Reconstruct the complete extracts from the saved text. A matching substring
// cannot prove that a claim includes the rest of the clause or its exception.
export function verifySummaryEvidence(
  documentVersionId: string,
  text: string,
  result: AISummaryResult,
) {
  const { source, clauses } = summarySource(documentVersionId, text)
  const bySegment = new Map(
    clauses.flatMap((clause) => {
      const first = clause.segments.find((segment) => segment.text.trim())
      return first ? [[first.id, clause] as const] : []
    }),
  )
  const invalid = () =>
    new Error('Summary citation does not match the agreement version')
  for (const section of result.sections) {
    for (const claim of section.claims) {
      let index = 0
      while (index < claim.citations.length) {
        const clause = bySegment.get(claim.citations[index].segmentId)
        if (!clause || clause.text.trim() !== claim.text) throw invalid()
        for (const expected of clauseCitations(source, clause.segments)) {
          const actual = claim.citations[index++]
          if (
            !actual ||
            actual.documentVersionId !== expected.documentVersionId ||
            actual.segmentId !== expected.segmentId ||
            actual.startOffset !== expected.startOffset ||
            actual.endOffset !== expected.endOffset ||
            actual.quote !== expected.quote
          )
            throw invalid()
        }
      }
    }
  }
}
