import assert from 'node:assert/strict'
import { test } from 'node:test'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  accountSignInErrors,
  demoSignInErrors,
} from '../features/auth/sign-in-validation'
import {
  accountFormSchema,
  contractDefaults,
} from '../features/contracts/account-form'
import { templateFormSchema } from '../features/templates/template-form'
import { fieldErrorProps } from '../components/field-error'
import { updateOrganizationRequestSchema } from '@pactly/contracts'

function form(fields: Record<string, string>) {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

test('account sign-in and registration report only the relevant fields', () => {
  const email = 'person@example.org'
  const login = form({ email: '  ', password: '' })
  assert.deepEqual(accountSignInErrors('login', login, ''), {
    email: 'Enter a valid email address.',
    password: 'Enter your password.',
  })
  assert.deepEqual(accountSignInErrors('request', login, ''), {
    email: 'Enter a valid email address.',
  })
  const fields = form({
    token: 'bad',
    name: '  ',
    organization: '  ',
    password: 'short',
    confirm: 'different',
  })
  assert.deepEqual(accountSignInErrors('verify', fields, email), {
    token: 'Enter the code from your email.',
    name: 'Enter your full name.',
    organization: 'Enter an organization name.',
    password: 'Use at least 15 characters.',
    confirm: 'Passwords do not match.',
  })
  fields.set('token', 'a'.repeat(64))
  fields.set('name', 'Alice')
  fields.set('password', 'valid password 123')
  fields.set('confirm', 'valid password 123')
  assert.deepEqual(
    accountSignInErrors('invitation', fields, '').organization,
    undefined,
  )
  fields.set('organization', 'Studio')
  assert.ok(
    !Object.values(accountSignInErrors('verify', fields, email)).some(Boolean),
  )
})

test('demo credentials retain their own password rule and reject whitespace names', () => {
  const fields = form({
    name: '  ',
    email: 'person@example.org',
    password: '123456',
    confirm: '123456',
    organization: 'Studio',
  })
  assert.deepEqual(demoSignInErrors('invite', fields), {
    name: 'Enter your full name.',
  })
  assert.equal(
    demoSignInErrors('register', fields).name,
    'Enter your full name.',
  )
  fields.set('name', 'Alice')
  fields.set('email', 'alice@localhost')
  assert.ok(!Object.values(demoSignInErrors('register', fields)).some(Boolean))
})

test('contract resolver maps required and dependent errors to their own controls', async () => {
  const resolve = zodResolver(accountFormSchema)
  const options = { fields: {}, shouldUseNativeValidation: false }
  const values = {
    ...contractDefaults(),
    title: ' ',
    counterparty: '',
    effective: '2027-01-02',
    expiry: '2027-01-01',
    value: '123',
    currency: '',
  }
  const invalid = await resolve(values, undefined, options)
  assert.equal(invalid.errors.title?.message, 'Enter a contract title.')
  assert.equal(invalid.errors.counterparty?.message, 'Enter a counterparty.')
  assert.match(invalid.errors.expiry?.message ?? '', /Expiry date/)
  assert.match(invalid.errors.currency?.message ?? '', /currency/)
  const corrected = await resolve(
    {
      ...values,
      title: 'Terms',
      counterparty: 'Acme',
      expiry: '2027-01-03',
      currency: 'LBP',
    },
    undefined,
    options,
  )
  assert.deepEqual(corrected.errors, {})
})

test('template validation keeps help text linked and reports errors separately', () => {
  const result = templateFormSchema(true, false).safeParse({
    name: ' ',
    description: 'x'.repeat(2001),
    text: '  ',
  })
  assert.equal(result.success, false)
  if (!result.success)
    assert.deepEqual(
      result.error.issues.map((i) => [i.path[0], i.message]),
      [
        ['name', 'Enter a template name.'],
        ['description', 'Description must be at most 2,000 characters.'],
        ['text', 'Choose a PDF or enter reference text.'],
      ],
    )
  assert.deepEqual(
    fieldErrorProps('template-text', 'Required', 'template-text-help'),
    {
      'aria-invalid': true,
      'aria-describedby': 'template-text-error template-text-help',
    },
  )
  assert.deepEqual(
    fieldErrorProps('template-text', undefined, 'template-text-help'),
    { 'aria-invalid': undefined, 'aria-describedby': 'template-text-help' },
  )
})

test('settings validate only changed fields and keep description clearing valid', () => {
  const invalid = updateOrganizationRequestSchema.safeParse({
    name: '  ',
    description: 'x'.repeat(2001),
  })
  assert.equal(invalid.success, false)
  if (!invalid.success)
    assert.deepEqual(
      invalid.error.issues.map((i) => i.message),
      [
        'Enter an organization name.',
        'Description must be at most 2,000 characters.',
      ],
    )
  assert.deepEqual(
    updateOrganizationRequestSchema.parse({ description: null }),
    { description: null },
  )
})
