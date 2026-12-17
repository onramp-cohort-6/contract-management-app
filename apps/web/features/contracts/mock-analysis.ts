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

function source(text: string, pattern: RegExp): Source | undefined {
  const parts = text.split(/(?=\n\d+\.\s+[A-Z])/)
  const part = parts.find((p) => pattern.test(p))
  if (!part) return undefined
  const heading = part.match(/^\s*(\d+)\.\s*([^\n]+)/)
  const [firstPage, secondPage] = documentPages(text)
  return {
    text: part.replace(/^\s*\d+\.\s*[^\n]+\n/, '').trim(),
    page:
      secondPage && text.indexOf(part.trimStart()) >= firstPage.length ? 2 : 1,
    label: heading ? `Clause ${heading[1]}` : 'Document',
  }
}

export function analyze(c: Contract) {
  const text = c.text
  const payment = source(text, /payment|invoice/i)
  const renewal = source(text, /renew/i)
  const termination = source(text, /terminat/i)
  const liability = source(text, /liabilit|material breach/i)
  const parties = source(text, /entered into by and between/i)
  const dates = source(text, /effective date:|expiry date:/i)
  const suggestions: Suggestion[] = []
  const add = (
    key: Suggestion['key'],
    label: string,
    value: string | undefined,
    ref: Source | undefined,
  ) => {
    const date = key === 'effective' || key === 'expiry'
    if (value && ref && (!date || validDate(value))) {
      suggestions.push({ key, label, value, source: ref })
    }
  }
  add(
    'counterparty',
    'Counterparty',
    text.match(/entered into by and between (.+?) and the organization/i)?.[1],
    parties,
  )
  add(
    'effective',
    'Effective date',
    text.match(/effective date:\s*(\d{4}-\d{2}-\d{2})/i)?.[1],
    dates,
  )
  add(
    'expiry',
    'Expiry date',
    text.match(/expiry date:\s*(\d{4}-\d{2}-\d{2})/i)?.[1],
    dates,
  )
  add('payment', 'Payment terms', payment?.text.split('\n')[0], payment)
  add('renewal', 'Renewal clause', renewal?.text.split('\n')[0], renewal)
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
    dates,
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
          : /part|counterparty/i.test(question)
            ? a.parties
            : /effective|expir|date/i.test(question)
              ? a.dates
              : undefined
  return ref
    ? { text: ref.text, source: ref }
    : {
        text: 'The available document text does not provide a supported answer to that question. Please review the original document.',
      }
}

export function compare(c: Contract, t: Template) {
  const a = analyze(c)
  const sentence = (pattern: RegExp) =>
    t.text
      .split(/(?<=[.!?])\s+/)
      .find((s) => pattern.test(s))
      ?.trim()
  const rows = [
    {
      topic: 'Payment',
      standard: sentence(/payment|invoice/i),
      current: a.payment,
    },
    { topic: 'Renewal', standard: sentence(/renew/i), current: a.renewal },
    {
      topic: 'Liability',
      standard: sentence(/liabilit/i),
      current: a.liability,
    },
    {
      topic: 'Termination',
      standard: sentence(/terminat/i),
      current: a.termination,
    },
    {
      topic: 'Confidentiality',
      standard: sentence(/confidential/i),
      current: source(c.text, /confidential/i),
    },
  ].filter((row) => row.standard || row.current)
  return rows.map((row) => {
    const standard = row.standard || 'Not found in template text'
    const current = row.current?.text || 'Not found in contract text'
    const bothThirty =
      row.topic === 'Payment' &&
      /(?:net|within)\s*30\s*days/i.test(standard) &&
      /(?:within|net)\s*30\s*days/i.test(current)
    const same = bothThirty || standard.toLowerCase() === current.toLowerCase()
    return {
      ...row,
      standard,
      current,
      source: row.current,
      result:
        !row.standard || !row.current
          ? 'Not found'
          : same
            ? 'Matching'
            : 'Review difference',
    }
  })
}
