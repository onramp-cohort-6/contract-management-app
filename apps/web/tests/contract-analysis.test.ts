import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Children, isValidElement, type ReactNode } from 'react'
import { ExtractionReview } from '../features/contracts/components/extraction-review'
import { documentPages } from '../features/contracts/document-pages'
import {
  analyze,
  answerQuestion,
  compare,
  type Suggestion,
} from '../features/contracts/mock-analysis'
import { emptyContract, initialOrganizations } from '../lib/demo-data'

const contract = (text: string) => ({ ...emptyContract(), text })
const template = (text: string) => ({
  ...initialOrganizations[0].templates[0],
  text,
})

function acceptButton(node: ReactNode): (() => void) | undefined {
  for (const child of Children.toArray(node)) {
    if (
      !isValidElement<{
        'aria-label'?: string
        onClick?: () => void
        children?: ReactNode
      }>(child)
    )
      continue
    if (child.props['aria-label'] === 'Accept Payment terms')
      return child.props.onClick
    const nested = acceptButton(child.props.children)
    if (nested) return nested
  }
}

test('accepting an edited suggestion passes the reviewed value and original citation', () => {
  const suggestion: Suggestion = {
    key: 'payment',
    label: 'Payment terms',
    value: 'Net 30 days.',
    source: { text: 'Net 30 days.', page: 1, label: 'Clause 2' },
  }
  const accepted: Suggestion[] = []
  const click = acceptButton(
    ExtractionReview({
      contract: contract(''),
      suggestions: [suggestion],
      canEdit: true,
      values: { payment: 'Edited payment terms.' },
      onValue: () => {},
      onAccept: (value) => accepted.push(value),
      onDismiss: () => {},
      onSource: () => {},
    }),
  )
  assert.ok(click)
  click()
  assert.deepEqual(accepted, [
    { ...suggestion, value: 'Edited payment terms.' },
  ])
  assert.equal(suggestion.value, 'Net 30 days.')
})

test('dedicated headings beat incidental mentions in summary, risks and questions', () => {
  const document = contract(
    [
      '1. SERVICES',
      'See the payment, renewal, termination, and liability provisions below.',
      '2. PAYMENT TERMS',
      'Invoices are due within 30 days.',
      '3. TERM AND RENEWAL',
      'This agreement will automatically renew unless either party gives notice.',
      '4. TERMINATION',
      'Either party may terminate for cause.',
      '5. LIMITATION OF LIABILITY',
      'The agreement does not specify a cap on liability.',
    ].join('\n'),
  )
  const summary = analyze(document)

  for (const [ref, question, label] of [
    [summary.payment, 'When is payment due?', 'Clause 2'],
    [summary.renewal, 'Does it renew?', 'Clause 3'],
    [summary.termination, 'Can I terminate?', 'Clause 4'],
    [
      summary.liability,
      'What happens if either party breaches the agreement?',
      'Clause 5',
    ],
  ] as const) {
    assert.equal(ref?.label, label)
    assert.deepEqual(answerQuestion(document, question).source, ref)
  }

  assert.deepEqual(
    summary.risks.map(({ source }) => source.label),
    ['Clause 5', 'Clause 3', 'Clause 2'],
  )
})

test('each valid date is extracted and cited from its own clause and demo page', () => {
  const document = contract(
    [
      '1. COMMENCEMENT',
      'Effective date: 2027-02-30',
      '2. EFFECTIVE DATE: 2027-02-01',
      'This clause establishes when the agreement starts.',
      '3. NOTICE',
      'A reference to 4. TERMINATION should not create a page break.',
      '4. TERMINATION',
      '5. END OF TERM',
      'Expiry date: 2027-12-31',
    ].join('\n'),
  )
  assert.match(documentPages(document.text)[1], /^4\. TERMINATION/)
  const dates = analyze(document).suggestions.filter(
    ({ key }) => key === 'effective' || key === 'expiry',
  )
  assert.deepEqual(
    dates.map(({ value, source }) => [value, source.label, source.page]),
    [
      ['2027-02-01', 'Clause 2', 1],
      ['2027-12-31', 'Clause 5', 2],
    ],
  )
  for (const suggestion of dates)
    assert.ok(suggestion.source.text.includes(suggestion.value))
  assert.deepEqual(
    answerQuestion(document, 'What is the effective date?').source,
    dates[0].source,
  )
  assert.deepEqual(
    answerQuestion(document, 'When does it expire?').source,
    dates[1].source,
  )
})

test('comparison keeps full template and contract provisions with their exceptions', () => {
  const current = contract(
    [
      '1. BACKGROUND',
      'The termination terms are set out below.',
      '4. TERMINATION',
      'Either party may terminate with notice. An exception applies to overdue invoices.',
      '',
      'Any refund remains subject to written approval.',
      '5. CONFIDENTIALITY',
      'Protect confidential information.',
    ].join('\n'),
  )
  const standard = template(
    [
      '1. TERMINATION',
      'Either party may terminate with notice. An exception applies to nonpayment.',
      '',
      'A refund requires approval.',
      '2. CONFIDENTIALITY',
      'Protect confidential information.',
    ].join('\n'),
  )
  const termination = compare(current, standard).find(
    ({ topic }) => topic === 'Termination',
  )
  assert.equal(
    termination?.standard,
    'Either party may terminate with notice. An exception applies to nonpayment.\n\nA refund requires approval.',
  )
  assert.equal(
    termination.current,
    'Either party may terminate with notice. An exception applies to overdue invoices.\n\nAny refund remains subject to written approval.',
  )
  assert.equal(termination.result, 'Review difference')
})

test('payment matching normalizes simple wording and compares every obligation', () => {
  const current = contract(
    'Payment is due within 30 days. A late fee of 2% applies unless the invoice is disputed. Disputes must be raised in writing.',
  )
  const terms =
    'A late fee of 2% applies unless the invoice is disputed. Disputes must be raised in writing.'
  const payment = (text: string) =>
    compare(current, template(text)).find(({ topic }) => topic === 'Payment')
  const equivalent = payment(
    `Standard payment: Net 30 days. ${terms} Liability capped at fees paid.`,
  )
  assert.equal(equivalent?.result, 'Matching')
  assert.equal(equivalent.standard, `Net 30 days. ${terms}`)
  for (const other of [
    'Net 30 days.',
    `Net 30 days. ${terms.replace('2%', '5%')}`,
    `Net 30 days. ${terms.replace('unless the invoice is disputed', 'even if the invoice is disputed')}`,
    `Net 30 days after receipt. ${terms}`,
    `Net 30 business days. ${terms}`,
  ])
    assert.equal(payment(other)?.result, 'Review difference')
})
