import {
  loginRequestSchema,
  registerRequestSchema,
  requestRegistrationEmailSchema,
  registerFromInvitationRequestSchema,
} from '@pactly/contracts'
import { z } from 'zod'

function confirmationError(data: FormData) {
  const confirm = data.get('confirm')
  if (!confirm) return 'Confirm your password.'
  if (confirm !== data.get('password')) return 'Passwords do not match.'
}

type Stage = 'login' | 'request' | 'verify' | 'invitation'

export function accountSignInErrors(
  stage: Stage,
  data: FormData,
  email: string,
) {
  const fields = {
    email: data.get('email') ?? email,
    password: data.get('password'),
    token: String(data.get('token') ?? '').trim(),
    name: data.get('name'),
  }
  const result =
    stage === 'login'
      ? loginRequestSchema.safeParse({
          email: fields.email,
          password: fields.password,
        })
      : stage === 'request'
        ? requestRegistrationEmailSchema.safeParse({ email: fields.email })
        : stage === 'invitation'
          ? registerFromInvitationRequestSchema.safeParse({
              token: fields.token,
              name: fields.name,
              password: fields.password,
            })
          : registerRequestSchema.safeParse({
              ...fields,
              organization: { name: data.get('organization') },
            })
  const errors: Record<string, string | undefined> = {}
  if (!result.success) {
    for (const issue of result.error.issues) {
      const field = String(issue.path[0])
      errors[field] ??= issue.message
    }
  }
  if (stage === 'verify' || stage === 'invitation') {
    errors.confirm = confirmationError(data)
  }
  return errors
}

export function demoSignInErrors(
  mode: 'login' | 'register' | 'invite',
  data: FormData,
) {
  const errors: Record<string, string | undefined> = {}
  if (mode !== 'login' && !String(data.get('name') ?? '').trim())
    errors.name = 'Enter your full name.'
  if (mode === 'invite') return errors
  if (!z.regexes.html5Email.test(String(data.get('email') ?? '').trim()))
    errors.email = 'Enter a valid email address.'
  const password = String(data.get('password') ?? '')
  if (!password) errors.password = 'Enter your password.'
  else if (password.length < 6) errors.password = 'Use at least 6 characters.'
  if (mode === 'register') {
    errors.confirm = confirmationError(data)
    if (!String(data.get('organization') ?? '').trim())
      errors.organization = 'Enter an organization name.'
  }
  return errors
}
