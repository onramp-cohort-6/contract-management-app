'use client'
import { useState, type FormEvent } from 'react'

export function fieldErrorProps(id: string, error?: string, helpId?: string) {
  return {
    'aria-invalid': error ? true : undefined,
    'aria-describedby':
      [error && id + '-error', helpId].filter(Boolean).join(' ') || undefined,
  }
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <p
      id={id + '-error'}
      role="alert"
      className="text-xs leading-relaxed text-destructive [overflow-wrap:anywhere]"
    >
      {message}
    </p>
  ) : null
}

// Wait for the error descriptions to be mounted before moving focus.
export function focusFirstInvalid(form: HTMLFormElement) {
  requestAnimationFrame(() => {
    form
      .querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)')
      ?.focus()
  })
}

type Errors = Record<string, string | undefined>

// For forms that already own their drafts. Only revisit fields that failed
// submission, including dependent fields such as password confirmation.
export function useFieldValidation(validate: (data: FormData) => Errors) {
  const [errors, setErrors] = useState<Errors>({})
  function check(form: HTMLFormElement) {
    const next = validate(new FormData(form))
    setErrors(next)
    if (!Object.values(next).some(Boolean)) return true
    focusFirstInvalid(form)
    return false
  }
  function revalidate(event: FormEvent<HTMLFormElement>) {
    const keys = Object.keys(errors)
    if (!keys.length) return
    const next = validate(new FormData(event.currentTarget))
    setErrors(
      Object.fromEntries(
        keys.filter((key) => next[key]).map((key) => [key, next[key]]),
      ),
    )
  }
  return { errors, check, revalidate, clear: () => setErrors({}) }
}
