import type { AIQuotedDate, AISummaryResult } from '@pactly/contracts'

const months = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]
const month = months.join('|')
const dates = new RegExp(
  String.raw`\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}([/.-])\d{1,2}\1(?:\d{4}|\d{2})|\d{1,2}\s+(?:${month})\s+\d{4}|(?:${month})\s+\d{1,2},?\s+\d{4})\b`,
  'gi',
)
const declaration =
  /^(?:(?:all )?dates(?: in this agreement)? (?:are |shall be |must be )?(?:written |expressed |formatted )?(?:as |in )|date format\s*:\s*)(dd[/.-]mm[/.-]yyyy|mm[/.-]dd[/.-]yyyy)[.!]?$/i
const paymentDate =
  /(?:^payment date\s*(?::|is|shall be)|\b(?:payment|fees?|invoice|amount) (?:is |are |shall be )?(?:due|payable) on)\s*$/i
// Match an instrument, not any noun followed by a date or a renewal verb.
// A notice, software version or service window can have its own dates.
export const instrument = String.raw`\b(?:agreement|contract|term|lease|licen[cs]e|rental)\b`
export const startEvent =
  '(?:is effective|takes effect|starts|commences|begins|(?:shall|will) (?:commence|begin|start|take effect))'
export const endEvent =
  '(?:(?:expires|ends|shall expire|will end) on|runs until|(?:(?:shall|will) remain|remains) in effect until)'
const start = new RegExp(
  String.raw`(?:^(?:the )?effective date\s*(?::|is|shall be)|${instrument} ${startEvent} (?:as of|on|from)|^effective (?:as of|on|from))\s*$`,
  'i',
)
const end = new RegExp(
  String.raw`(?:^(?:the )?(?:expiry|expiration) date\s*(?::|is|shall be)|${instrument} ${endEvent})\s*$`,
  'i',
)
type DateTopic = 'effective_date' | 'expiry_date'
const coordinatedEnd = new RegExp(String.raw`^\s*,?\s*and ${endEvent}\s*$`, 'i')
const coordinatedStart = new RegExp(
  String.raw`^\s*,?\s*and ${startEvent} on\s*$`,
  'i',
)
const limitedScope =
  /\b(?:third[- ]party|attachments?|annex(?:es)?|exhibits?|notices?)\b/i
const attachmentHeading =
  /^(?:annex|appendix|attachment|exhibit)\s+[a-z0-9]+(?:\s*[:.—-].*)?$/i

function* mentions(text: string) {
  for (const match of text.matchAll(dates)) {
    const end = match.index + match[0].length
    if (/[./-]\d$/.test(text.slice(end, end + 2))) continue
    yield match
  }
}

// An omitted subject can carry over only across adjacent date predicates.
// A new noun phrase between the dates breaks that relationship.
export function agreementDateMentions(text: string) {
  let previousEnd = 0
  let previousTopic: DateTopic | undefined
  return Array.from(mentions(text), (match) => {
    const prefix = text.slice(0, match.index)
    const connector = text.slice(previousEnd, match.index)
    let topic: DateTopic | undefined
    const subordinateTerm =
      /\b(?:renewal|extension|payment|notice|trial) term\b[^.!?\n]*$/i.test(
        prefix,
      )
    if (!subordinateTerm && start.test(prefix)) topic = 'effective_date'
    else if (!subordinateTerm && end.test(prefix)) topic = 'expiry_date'
    else if (
      previousTopic === 'effective_date' &&
      coordinatedEnd.test(connector)
    )
      topic = 'expiry_date'
    else if (
      previousTopic === 'expiry_date' &&
      coordinatedStart.test(connector)
    )
      topic = 'effective_date'
    previousTopic = topic
    previousEnd = match.index + match[0].length
    return { quote: match[0], topic, payment: paymentDate.test(prefix) }
  })
}

function calendar(year: number, month: number, day: number) {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (!year || !days[month - 1] || day < 1 || day > days[month - 1]) return null
  return [year, month, day]
    .map((n, i) => String(n).padStart(i ? 2 : 4, '0'))
    .join('-')
}

function candidates(quote: string) {
  const [a, b, c] = quote.toLowerCase().split(/[, ./\s-]+/)
  if (a.length === 4 && /^\d+$/.test(a)) return { fixed: calendar(+a, +b, +c) }
  if (months.includes(a))
    return { fixed: calendar(+c, months.indexOf(a) + 1, +b) }
  if (months.includes(b))
    return { fixed: calendar(+c, months.indexOf(b) + 1, +a) }
  if (c.length !== 4) return { shortYear: true }
  return { mdy: calendar(+c, +a, +b), dmy: calendar(+c, +b, +a) }
}

// ISO and named months identify a date but give no evidence about the
// order of numeric fields. Conflicting evidence disables inference.
export function agreementDates(text: string) {
  const orders = new Set<'mdy' | 'dmy'>()
  let explicit = false
  for (const sentence of text.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/)) {
    if (attachmentHeading.test(sentence.trim())) break
    const match = declaration.exec(sentence.trim())
    if (match) {
      orders.add(match[1].toLowerCase().startsWith('dd') ? 'dmy' : 'mdy')
      explicit = true
    }
    // Infer only from agreement terms with a date-bearing phrase directly
    // before the number. Standalone IDs and version strings are not evidence.
    if (limitedScope.test(sentence)) continue
    for (const { quote, topic, payment } of agreementDateMentions(sentence)) {
      if (!topic && !payment) continue
      const { mdy, dmy } = candidates(quote)
      if (mdy && !dmy) orders.add('mdy')
      if (dmy && !mdy) orders.add('dmy')
    }
  }

  return (
    excerpt: string,
    topic?: AISummaryResult['sections'][number]['key'],
  ): AIQuotedDate[] => {
    const found = agreementDateMentions(excerpt)
    const selected =
      (topic === 'effective_date' || topic === 'expiry_date') &&
      found.some((date) => date.topic)
        ? found.filter((date) => date.topic === topic)
        : found
    return selected.map(({ quote }) => {
      const { fixed, shortYear, mdy, dmy } = candidates(quote)
      if (shortYear) return { quote, basis: 'ambiguous', iso: null }
      if (mdy && dmy && mdy !== dmy) {
        if (orders.size !== 1 || limitedScope.test(excerpt))
          return { quote, basis: 'ambiguous', iso: null }
        return {
          quote,
          basis: explicit ? 'explicit' : 'inferred',
          iso: orders.has('mdy') ? mdy : dmy,
        }
      }
      const iso = fixed ?? mdy ?? dmy ?? null
      return { quote, basis: iso ? 'calendar' : 'invalid', iso }
    })
  }
}
