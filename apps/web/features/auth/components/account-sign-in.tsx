'use client'

import { useRef, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { fieldClass } from '@/components/layout-classes'
import { errorMessage, type createApiClient } from '@/lib/api-client'
import { AuthCard } from './auth-card'

export function AccountSignIn({
  api,
  onLogin,
  notice,
  onRetryLogout,
}: {
  api: ReturnType<typeof createApiClient>
  onLogin: (input: { email: string; password: string }) => Promise<void>
  notice?: string
  onRetryLogout?: () => void
}) {
  const [stage, setStage] = useState<'login' | 'request' | 'verify'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const submitting = useRef(false)

  function changeStage(next: typeof stage) {
    setStage(next)
    setError('')
    setMessage('')
    setPassword('')
    setShow(false)
  }

  return (
    <AuthCard
      title={
        stage === 'login'
          ? 'Welcome back'
          : stage === 'request'
            ? 'Create your workspace'
            : 'Verify your email'
      }
      description={
        stage === 'login'
          ? 'Sign in to your Pactly account.'
          : stage === 'request'
            ? 'We’ll send a code to verify your email address.'
            : 'Enter the code from your email and choose a password for your account.'
      }
    >
      {(notice || message) && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          {message || notice}
        </p>
      )}
      {onRetryLogout && (
        <Button className="mt-3" variant="outline" onClick={onRetryLogout}>
          Retry sign out
        </Button>
      )}
      <form
        key={stage}
        onSubmit={async (event) => {
          event.preventDefault()
          if (submitting.current) return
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
              if (data.get('confirm') !== submittedPassword) {
                setError('Passwords do not match.')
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
            setError(errorMessage(cause))
          } finally {
            submitting.current = false
            setBusy(false)
          }
        }}
      >
        <fieldset disabled={busy} className="min-w-0">
          {stage !== 'verify' ? (
            <div className={fieldClass}>
              <Label htmlFor="account-email">Email address</Label>
              <Input
                id="account-email"
                name="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@company.com"
              />
            </div>
          ) : (
            <>
              <p className="mt-4 text-xs break-all text-muted-foreground">
                {email}
              </p>
              <div className={fieldClass}>
                <Label htmlFor="account-token">Verification code</Label>
                <Input
                  id="account-token"
                  name="token"
                  autoComplete="one-time-code"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                />
              </div>
              <div className={fieldClass}>
                <Label htmlFor="account-name">Full name</Label>
                <Input
                  id="account-name"
                  name="name"
                  autoComplete="name"
                  required
                  maxLength={200}
                />
              </div>
              <div className={fieldClass}>
                <Label htmlFor="account-organization">Organization name</Label>
                <Input
                  id="account-organization"
                  name="organization"
                  required
                  maxLength={200}
                />
              </div>
            </>
          )}
          {stage !== 'request' && (
            <div className={fieldClass}>
              <Label htmlFor="account-password">Password</Label>
              <div className="flex min-w-0 items-center gap-1">
                <Input
                  id="account-password"
                  name="password"
                  type={show ? 'text' : 'password'}
                  autoComplete={
                    stage === 'login' ? 'current-password' : 'new-password'
                  }
                  required
                  value={password}
                  minLength={stage === 'verify' ? 15 : undefined}
                  maxLength={1024}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-lg"
                  aria-label={show ? 'Hide password' : 'Show password'}
                  onClick={() => setShow(!show)}
                >
                  {show ? <EyeOff size={16} /> : <Eye size={16} />}
                </Button>
              </div>
              {stage === 'verify' && (
                <p className="text-xs text-muted-foreground">
                  Use at least 15 characters.
                </p>
              )}
            </div>
          )}
          {stage === 'verify' && (
            <div className={fieldClass}>
              <Label htmlFor="account-confirm">Confirm password</Label>
              <Input
                id="account-confirm"
                name="confirm"
                type="password"
                autoComplete="new-password"
                required
              />
            </div>
          )}
        </fieldset>
        {error && (
          <p
            role="alert"
            className="mt-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-700"
          >
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {busy
            ? 'Please wait…'
            : stage === 'login'
              ? 'Sign in'
              : stage === 'request'
                ? 'Send verification code'
                : 'Create workspace'}
        </Button>
      </form>
      <div className="mt-3 flex flex-wrap justify-center text-xs">
        {stage === 'login' ? (
          <Button
            type="button"
            variant="link"
            disabled={busy}
            onClick={() => changeStage('request')}
          >
            Create an account
          </Button>
        ) : (
          <>
            <Button
              type="button"
              variant="link"
              disabled={busy}
              onClick={() => changeStage('login')}
            >
              Back to sign in
            </Button>
            {stage === 'verify' && (
              <Button
                type="button"
                variant="link"
                disabled={busy}
                onClick={() => changeStage('request')}
              >
                Request a code
              </Button>
            )}
          </>
        )}
      </div>
      <a
        className="mt-3 block text-center text-xs font-medium text-primary underline"
        href="/dashboard?mode=demo"
      >
        Open demo workspace
      </a>
    </AuthCard>
  )
}
