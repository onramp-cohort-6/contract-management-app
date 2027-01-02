import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agreementDates } from '../src/ai/agreement-dates.js'

test('calendar validity resolves numeric order, ISO and both named-month forms', () => {
  const text =
    '03/31/2026 31/03/2026 2024-02-29 February 29, 2000 29 February 2028 03/03/2026'
  const dates = agreementDates(text)(text)
  assert.deepEqual(
    dates.map((d) => d.iso),
    [
      '2026-03-31',
      '2026-03-31',
      '2024-02-29',
      '2000-02-29',
      '2028-02-29',
      '2026-03-03',
    ],
  )
  assert.ok(dates.every((d) => d.basis === 'calendar'))
  assert.equal(dates[3].quote, 'February 29, 2000')
})

test('invalid days and century leap years never establish a convention', () => {
  const text =
    '31/04/2026 02/29/1900 2023-02-29 31 June 2026 00/02/2026 13/13/2026'
  const dates = agreementDates(text)(text)
  assert.equal(dates.length, 6)
  assert.ok(dates.every((d) => d.basis === 'invalid' && d.iso === null))
  assert.equal(agreementDates(text)('03/04/2026')[0].basis, 'ambiguous')
})

test('a declaration, consistent evidence and mixed evidence have different outcomes', () => {
  const quote = '03/04/2026'
  for (const [text, basis, iso] of [
    ['Date format: DD/MM/YYYY', 'explicit', '2026-04-03'],
    ['Dates are written in MM/DD/YYYY', 'explicit', '2026-03-04'],
    [
      'The agreement starts on 31/03/2026. Payment is due on 29/02/2028.',
      'inferred',
      '2026-04-03',
    ],
    ['Payment is due on 03/31/2026.', 'inferred', '2026-03-04'],
    [
      'The agreement starts on 31/03/2026. Payment is due on 03/31/2026.',
      'ambiguous',
      null,
    ],
    [
      'Date format: DD/MM/YYYY. Payment is due on 03/31/2026.',
      'ambiguous',
      null,
    ],
    ['Third-party dates are written in DD/MM/YYYY.', 'ambiguous', null],
    ['Dates are written in DD/MM/YYYY for notices.', 'ambiguous', null],
    ['Attachment date format: DD/MM/YYYY.', 'ambiguous', null],
    ['Annex A\nDate format: DD/MM/YYYY.', 'ambiguous', null],
    ['Invoice dates are written in DD/MM/YYYY.', 'ambiguous', null],
    ['A notice is effective on 31/03/2026.', 'ambiguous', null],
    [
      'Software version is 31.03.2026. Reference number: 28/02/2026.',
      'ambiguous',
      null,
    ],
    ['The software version is effective on 31.03.2026.', 'ambiguous', null],
    ['2026-03-31 and 31 March 2026', 'ambiguous', null],
  ]) {
    assert.deepEqual(agreementDates(text!)(quote), [{ quote, basis, iso }])
  }
})
