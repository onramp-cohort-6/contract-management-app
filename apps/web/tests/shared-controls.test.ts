import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { defaultLocale, TZDate } from 'react-day-picker'
import { fr } from 'react-day-picker/locale'
import { Calendar } from '../components/ui/calendar'
import { Checkbox } from '../components/ui/checkbox'

test('calendar uses the DayPicker locale and the displayed zoned date', () => {
  const timeZone = 'Pacific/Kiritimati'
  const day = new TZDate(2026, 0, 1, timeZone)
  const options = {
    mode: 'single' as const,
    selected: day,
    today: day,
    month: day,
    startMonth: day,
    endMonth: new TZDate(2026, 11, 1, timeZone),
    captionLayout: 'dropdown-months' as const,
    timeZone,
  }
  const expectedDate =
    /<button[^>]*data-day="2026-01-01"[^>]*data-selected-single="true"/

  const english = renderToStaticMarkup(createElement(Calendar, options))
  assert.ok(english.includes(`lang="${defaultLocale.code}"`))
  assert.match(english, /<option[^>]*>Jan<\/option>/)
  assert.match(english, expectedDate)

  const french = renderToStaticMarkup(
    createElement(Calendar, { ...options, locale: fr }),
  )
  assert.match(french, /<option[^>]*>janv\.<\/option>/)
  assert.match(french, expectedDate)
})

test('checkbox renders a distinct mixed indicator and preserves binary states', () => {
  const mixed = renderToStaticMarkup(
    createElement(Checkbox, { indeterminate: true }),
  )
  assert.match(mixed, /aria-checked="mixed"/)
  assert.match(mixed, /lucide-minus/)
  assert.doesNotMatch(mixed, /lucide-check(?:\s|")/)

  const checked = renderToStaticMarkup(
    createElement(Checkbox, { defaultChecked: true }),
  )
  assert.match(checked, /aria-checked="true"/)
  assert.match(checked, /lucide-check(?:\s|")/)

  const unchecked = renderToStaticMarkup(createElement(Checkbox))
  assert.match(unchecked, /aria-checked="false"/)
  assert.doesNotMatch(unchecked, /<svg/)
})
