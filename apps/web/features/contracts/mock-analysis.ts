import { type Contract, type Template } from '@/lib/demo-data'
import { validDate } from '@/features/contracts/contract-query'
import { documentPages } from '@/features/contracts/document-pages'

export type Source = { text: string; page: number; label: string }
export type Suggestion = {
  key: 'counterparty' | 'effective' | 'expiry' | 'payment' | 'renewal'
  label: string
  value: string
  source: Source
}

const topics = {
  payment: {
    heading:
      /^(?:standard payment|payment(?: terms?| conditions?| schedule)?|fees(?: and (?:payment|invoicing))?|invoicing(?: and payment)?)$/i,
    start:
      /^(?:standard payment|payments?|invoices?|fees (?:are|shall|must|will)|net \d+ (?:(?:business|calendar) )?days?)\b/i,
    mention: /\b(?:payments?|invoices?|invoicing)\b/i,
  },
  renewal: {
    heading: /^(?:(?:term|duration) and )?renewal(?: terms?| clause)?$/i,
    start:
      /^(?:renewal|automatic renewal|(?:this|the) agreement (?:will|shall) (?:automatically renew|renew))\b/i,
    mention: /\brenew\w*\b/i,
  },
  termination: {
    heading: /^(?:(?:term and |early )?termination|termination and notice)$/i,
    start: /^(?:termination|mutual termination|either party may terminate)\b/i,
    mention: /\bterminat\w*\b/i,
  },
  liability: {
    heading: /^(?:liability(?: and damages)?|limitation of liability)$/i,
    start: /^(?:liability|limitation of liability|neither party is liable)\b/i,
    mention: /\b(?:liabilit\w*|material breach)\b/i,
  },
  confidentiality: {
    heading:
      /^(?:confidentiality(?: obligations)?|confidential information|non-disclosure)$/i,
    start: /^(?:confidentiality|confidential information|non-disclosure)\b/i,
    mention: /\bconfidential\w*\b/i,
  },
}
type Topic = keyof typeof topics
type Clause = Source & { heading?: string; topic?: Topic }
const topicNames: Topic[] = [
  'payment',
  'renewal',
  'liability',
  'termination',
  'confidentiality',
]
const dateHeadings = {
  effective: /^(?:effective|start) date$/i,
  expiry: /^(?:expiry|expiration|end) date$/i,
}

function clauses(text: string): Clause[] {
  return documentPages(text).flatMap((pageText, index) => {
    const page = index + 1
    const result: Clause[] = []
    let heading: string | undefined, number: string | undefined
    let inlineTopic: Topic | undefined
    let lines: string[] = []

    function flush() {
      const body = lines.join('\n').trim()
      lines = []
      if (!body) return
      if (heading && !inlineTopic) {
        result.push({
          text: body,
          heading,
          page,
          label: number ? `Clause ${number}` : heading,
        })
        return
      }
      // The seed templates also use plain prose without headings.
      let topic = inlineTopic
      let initialHeading = heading
      let sentences: string[] = []
      function pushProvision() {
        result.push({
          text: sentences.join('').trim(),
          heading: initialHeading,
          topic,
          page,
          label: initialHeading ?? 'Document',
        })
        initialHeading = undefined
        sentences = []
      }
      for (const sentence of body.split(/(?<=[.!?])(?=\s+)|(?=\n[ \t]*\n)/)) {
        const next = topicNames.find((key) =>
          topics[key].start.test(sentence.trimStart()),
        )
        if (
          next &&
          next !== topic &&
          (!topic || !topics[topic].mention.test(sentence))
        ) {
          if (sentences.length) pushProvision()
          topic = next
        }
        sentences.push(sentence)
      }
      pushProvision()
    }

    for (const line of pageText.split(/\r?\n/)) {
      const numbered = line.match(/^\s*(\d+)[.)]\s+(.+)$/)
      const title = (numbered?.[2] ?? line).trim()
      const colon = title.indexOf(':')
      const candidate = colon < 0 ? title : title.slice(0, colon).trim()
      const topic = topicNames.find((key) =>
        topics[key].heading.test(candidate),
      )
      const date = Object.values(dateHeadings).some((pattern) =>
        pattern.test(candidate),
      )
      const numberedHeading =
        numbered &&
        !/[.!?;]$/.test(candidate) &&
        candidate
          .split(/\s+/)
          .every(
            (word) =>
              /^[A-Z0-9]/.test(word) ||
              /^(?:and|or|of|the|for|to|in|on)$/.test(word),
          )
      if (topic || (date && (numbered || colon < 0)) || numberedHeading) {
        flush()
        heading = candidate
        number = numbered?.[1]
        inlineTopic = !numbered && colon >= 0 ? topic : undefined
        if (colon >= 0) lines.push(title.slice(colon + 1).trim())
      } else {
        lines.push(line)
      }
    }
    flush()
    return result
  })
}

function selectClause(parts: Clause[], topic: Topic): Source | undefined {
  const { heading, mention } = topics[topic]
  return (
    parts.find((part) => part.heading && heading.test(part.heading)) ??
    parts.find((part) => part.topic === topic) ??
    parts.find((part) => mention.test(part.text))
  )
}

function selectDate(parts: Clause[], key: keyof typeof dateHeadings) {
  const pattern = dateHeadings[key]
  for (const { heading, text, page, label } of parts) {
    const value =
      heading && pattern.test(heading)
        ? text.match(/^(\d{4}-\d{2}-\d{2})\b/)?.[1]
        : undefined
    if (value && validDate(value))
      return { value, source: { text: `${heading}: ${value}`, page, label } }
  }
  for (const { text, page, label } of parts) {
    const fields = text.matchAll(
      /\b((?:effective|start|expiry|expiration|end) date)\s*:\s*(\d{4}-\d{2}-\d{2})\b/gi,
    )
    for (const [excerpt, field, value] of fields) {
      if (pattern.test(field) && validDate(value))
        return { value, source: { text: excerpt, page, label } }
    }
  }
}

export function analyze(c: Contract) {
  const text = c.text
  const parts = clauses(text)
  const payment = selectClause(parts, 'payment')
  const renewal = selectClause(parts, 'renewal')
  const termination = selectClause(parts, 'termination')
  const liability = selectClause(parts, 'liability')
  const parties = parts.find((part) =>
    /entered into by and between/i.test(part.text),
  )
  const effective = selectDate(parts, 'effective')
  const expiry = selectDate(parts, 'expiry')
  const suggestions: Suggestion[] = []
  const add = (
    key: Suggestion['key'],
    label: string,
    value: string | undefined,
    ref: Source | undefined,
  ) => {
    if (value && ref) {
      suggestions.push({ key, label, value, source: ref })
    }
  }
  add(
    'counterparty',
    'Counterparty',
    parties?.text.match(
      /entered into by and between (.+?) and the organization/i,
    )?.[1],
    parties,
  )
  add('effective', 'Effective date', effective?.value, effective?.source)
  add('expiry', 'Expiry date', expiry?.value, expiry?.source)
  add('payment', 'Payment terms', payment?.text, payment)
  add('renewal', 'Renewal clause', renewal?.text, renewal)
  const automaticRenewal = renewal?.text
    .split(/(?<=[.!?])\s+/)
    .some(
      (sentence) =>
        /automatically renew|renew automatically|automatic renewal/i.test(
          sentence,
        ) &&
        !/\b(?:no|without)\s+automatic\s+renewal\b|\b(?:does(?:n't|\s+not)|do(?:n't|\s+not)|will\s+not|won't|shall\s+not|cannot|can(?:'t|\s+not))\s+(?:automatically\s+renew|renew\s+automatically)\b/i.test(
          sentence,
        ),
    )
  const risks = [
    liability &&
    /does not specify a cap|no (?:liability )?cap|unlimited liability/i.test(
      liability.text,
    )
      ? {
          title: 'Unlimited liability',
          severity: 'High',
          description:
            'The document indicates no liability cap. Review the potential exposure.',
          source: liability,
        }
      : null,
    renewal && automaticRenewal
      ? {
          title: 'Automatic renewal',
          severity: 'Medium',
          description:
            'Review the renewal and notice provisions before the deadline.',
          source: renewal,
        }
      : null,
    payment
      ? {
          title: 'Payment deadline',
          severity: 'Low',
          description: 'Review the payment and dispute timing in the document.',
          source: payment,
        }
      : null,
  ].filter((r): r is NonNullable<typeof r> => Boolean(r))
  return {
    payment,
    renewal,
    termination,
    liability,
    parties,
    effectiveDate: effective?.source,
    expiryDate: expiry?.source,
    confidentiality: selectClause(parts, 'confidentiality'),
    suggestions,
    risks,
  }
}

export function answerQuestion(
  c: Contract,
  question: string,
): { text: string; source?: Source } {
  const a = analyze(c)
  const ref = /terminat/i.test(question)
    ? a.termination
    : /pay|invoice/i.test(question)
      ? a.payment
      : /renew/i.test(question)
        ? a.renewal
        : /breach|liabilit/i.test(question)
          ? a.liability
          : /effective|start date/i.test(question)
            ? a.effectiveDate
            : /expir|end date/i.test(question)
              ? a.expiryDate
              : /\bpart(?:y|ies)\b|counterparty/i.test(question)
                ? a.parties
                : /\bdates?\b/i.test(question)
                  ? (a.effectiveDate ?? a.expiryDate)
                  : undefined
  return ref
    ? { text: ref.text, source: ref }
    : {
        text: 'The available document text does not provide a supported answer to that question. Please review the original document.',
      }
}

function normalizeProvision(text: string, topic: Topic) {
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\.$/, '')
  // Keep payment triggers, exceptions, and later obligations in the comparison.
  return topic === 'payment'
    ? normalized
        .replace(/^net (\d+) (day(?:s)?)\b/, 'payment due within $1 $2')
        .replace(/^payment is due within\b/, 'payment due within')
    : normalized
}

export function compare(c: Contract, t: Template) {
  const analysis = analyze(c)
  const template = clauses(t.text)
  return topicNames.flatMap((topic) => {
    const standard = selectClause(template, topic)?.text
    const source = analysis[topic]
    if (!standard && !source) return []
    return [
      {
        topic: topic[0].toUpperCase() + topic.slice(1),
        standard: standard ?? 'Not found in template text',
        current: source?.text ?? 'Not found in contract text',
        source,
        result:
          !standard || !source
            ? 'Not found'
            : normalizeProvision(standard, topic) ===
                normalizeProvision(source.text, topic)
              ? 'Matching'
              : 'Review difference',
      },
    ]
  })
}
