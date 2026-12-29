import { accountSignInErrors } from './sign-in-validation'
import { useFieldValidation } from '@/components/field-error'
import { useState, useRef, type FormEvent } from 'react'
import { ApiError, errorMessage, type createApiClient } from '@/lib/api-client'

export type AccountSignInProps = {
  api: ReturnType<typeof createApiClient>
  onLogin: (input: { email: string; password: string }) => Promise<void>
  notice?: string
  onRetryLogout?: () => void
  onRegisterInvitation: (input: {
    token: string
    name: string
    password: string
  }) => Promise<{ user: { email: string } }>
}
export function useAccountSignIn({
  api,
  onLogin,
  onRegisterInvitation,
}: AccountSignInProps) {
  const [stage, setStage] = useState<
    'login' | 'request' | 'verify' | 'invitation'
  >('login')
  const choosingPassword = stage === 'verify' || stage === 'invitation'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const validation = useFieldValidation((data) =>
    accountSignInErrors(stage, data, email),
  )
  const submitting = useRef(false)

  function changeStage(next: typeof stage) {
    validation.clear()
    setStage(next)
    setError('')
    setMessage('')
    setPassword('')
    setShow(false)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current) return
    if (!validation.check(event.currentTarget)) return
    const data = new FormData(event.currentTarget)
    const submittedEmail = String(data.get('email') ?? email)
    const submittedPassword = String(data.get('password') ?? '')
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      if (stage === 'login')
        await onLogin({
          email: submittedEmail,
          password: submittedPassword,
        })
      else if (stage === 'request') {
        await api.requestCode({ email: submittedEmail })
        setEmail(submittedEmail.trim().toLowerCase())
        changeStage('verify')
        setMessage(
          'If this address is eligible, a verification code is on its way.',
        )
      } else {
        if (stage === 'invitation') {
          const { user } = await onRegisterInvitation({
            token: String(data.get('token') ?? '').trim(),
            name: String(data.get('name') ?? ''),
            password: submittedPassword,
          })
          setEmail(user.email)
          changeStage('login')
          setMessage('Your account is ready. Sign in to open your workspace.')
          return
        }
        await api.register({
          email,
          token: String(data.get('token') ?? '').trim(),
          name: data.get('name'),
          password: submittedPassword,
          organization: { name: data.get('organization') },
        })
        changeStage('login')
        setMessage('Your account is ready. Sign in to continue.')
      }
    } catch (cause) {
      const message = errorMessage(cause)
      setError(
        stage === 'invitation' &&
          cause instanceof ApiError &&
          (!cause.status || cause.status >= 500)
          ? `${message} If the account was created, sign in with the invited email and your chosen password.`
          : message,
      )
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  return {
    stage,
    choosingPassword,
    email,
    setEmail,
    password,
    setPassword,
    show,
    setShow,
    busy,
    message,
    error,
    changeStage,
    validation,
    submit,
  }
}
