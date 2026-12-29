'use client'
import { demoSignInErrors } from '../sign-in-validation'
import {
  FieldError,
  fieldErrorProps,
  useFieldValidation,
} from '@/components/field-error'
import { fieldClass, calloutClass } from '@/components/layout-classes'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useState } from 'react'
import { PasswordInput } from './password-input'
import { AuthCard } from './auth-card'
import { today } from '@/lib/dates'
import { type Organization } from '@/lib/demo-models'
import { PactlySelect } from '@/components/pactly-select'

export function AuthScreen({
  organizations,
  onLogin,
  onRegister,
  onAccept,
}: {
  organizations: Organization[]
  onLogin: (email: string) => string | void
  onRegister: (name: string, org: string, email: string) => void
  onAccept: (orgId: string, invitationId: string, name: string) => boolean
}) {
  const [mode, setMode] = useState<'login' | 'register' | 'invite'>('login')
  const [show, setShow] = useState(false)
  const [name, setName] = useState('')
  const [org, setOrg] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const validation = useFieldValidation((data) => demoSignInErrors(mode, data))
  const [selected, setSelected] = useState('')
  const invitations = organizations.flatMap((o) =>
    o.invitations.map((i) => ({ organization: o, invitation: i })),
  )
  const chosen = invitations.find(
    ({ organization, invitation }) =>
      `${organization.id}:${invitation.id}` === selected,
  )
  const valid =
    chosen?.invitation.status === 'Pending' &&
    chosen.invitation.expiry >= today()
  return (
    <AuthCard
      demo
      footer={
        <a
          className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:underline"
          href="/dashboard?mode=account"
        >
          Use an account workspace
        </a>
      }
      title={
        mode === 'login'
          ? 'Welcome back'
          : mode === 'register'
            ? 'Create your workspace'
            : 'You’re invited'
      }
      description={
        mode === 'login'
          ? 'Sign in to the demo workspace. Use a sample password.'
          : mode === 'register'
            ? 'Create a demo workspace. Use a sample password.'
            : 'Choose a demo invitation to join a workspace.'
      }
    >
      {mode === 'invite' ? (
        <form
          noValidate
          onChange={validation.revalidate}
          onSubmit={(e) => {
            e.preventDefault()
            if (!validation.check(e.currentTarget)) return
            if (
              chosen &&
              onAccept(
                chosen.organization.id,
                chosen.invitation.id,
                name.trim(),
              )
            )
              setError('')
            else setError('This invitation is no longer available.')
          }}
        >
          <div className={`${fieldClass}`}>
            <Label htmlFor="invitation">Invitation</Label>
            <PactlySelect
              id="invitation"
              value={selected}
              items={[
                { value: '', label: 'Select an invitation' },
                ...invitations.map(({ organization, invitation }) => ({
                  value: `${organization.id}:${invitation.id}`,
                  label: `${invitation.email} · ${organization.name} · ${invitation.status === 'Pending' && invitation.expiry < today() ? 'Expired' : invitation.status}`,
                })),
              ]}
              onValueChange={(value) => {
                setSelected(value)
                setError('')
              }}
            />
          </div>
          {chosen && (
            <div className={calloutClass}>
              Invited to {chosen.organization.name} as {chosen.invitation.role}.{' '}
              {valid
                ? 'Ready to accept.'
                : chosen.invitation.status === 'Accepted'
                  ? 'This invitation has already been used.'
                  : 'This invitation has expired.'}
            </div>
          )}
          <div className={`${fieldClass}`}>
            <Label htmlFor="invite-name">Your name</Label>
            <Input
              {...fieldErrorProps('invite-name', validation.errors.name)}
              id="invite-name"
              name="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder="Your name"
            />
            <FieldError id="invite-name" message={validation.errors.name} />
          </div>
          {error && (
            <p
              role="alert"
              className="mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]"
            >
              {error}
            </p>
          )}
          <Button
            variant="default"
            size="default"
            type="submit"
            disabled={!valid}
          >
            Accept invitation &amp; sign in
          </Button>
          <Button
            type="button"
            variant="outline"
            size="default"
            onClick={() => {
              validation.clear()
              setMode('register')
              setError('')
            }}
          >
            Create a new account
          </Button>
          <div className="flex flex-wrap items-center justify-center gap-2 text-sm text-muted-foreground">
            <Button
              type="button"
              variant="link"
              size="default"
              onClick={() => {
                validation.clear()
                setMode('login')
                setError('')
              }}
            >
              Back to sign in
            </Button>
          </div>
        </form>
      ) : (
        <form
          noValidate
          onChange={validation.revalidate}
          onSubmit={(e) => {
            e.preventDefault()
            if (!validation.check(e.currentTarget)) return
            setError('')
            if (mode === 'login') {
              const issue = onLogin(email)
              if (issue) setError(issue)
            } else {
              onRegister(name.trim(), org.trim(), email.trim())
            }
          }}
        >
          {mode === 'register' && (
            <div className={`${fieldClass}`}>
              <Label htmlFor="name">Full name</Label>
              <Input
                {...fieldErrorProps('name', validation.errors.name)}
                id="name"
                name="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="Your name"
              />
              <FieldError id="name" message={validation.errors.name} />
            </div>
          )}
          <div className={`${fieldClass}`}>
            <Label htmlFor="email">Email address</Label>
            <Input
              {...fieldErrorProps('email', validation.errors.email)}
              id="email"
              name="email"
              autoComplete="username"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="you@company.com"
            />
            <FieldError id="email" message={validation.errors.email} />
          </div>
          <div className={`${fieldClass}`}>
            <Label htmlFor="password">Password</Label>
            <PasswordInput
              {...fieldErrorProps('password', validation.errors.password)}
              id="password"
              name="password"
              visible={show}
              onToggle={() => setShow(!show)}
              autoComplete={
                mode === 'login' ? 'current-password' : 'new-password'
              }
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="Enter your password"
            />
            <FieldError id="password" message={validation.errors.password} />
          </div>
          {mode === 'register' && (
            <>
              <div className={`${fieldClass}`}>
                <Label htmlFor="confirm">Confirm password</Label>
                <Input
                  {...fieldErrorProps('confirm', validation.errors.confirm)}
                  id="confirm"
                  name="confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  required
                />
                <FieldError id="confirm" message={validation.errors.confirm} />
              </div>
              <div className={`${fieldClass}`}>
                <Label htmlFor="organization">Organization name</Label>
                <Input
                  {...fieldErrorProps(
                    'organization',
                    validation.errors.organization,
                  )}
                  id="organization"
                  name="organization"
                  value={org}
                  onChange={(e) => setOrg(e.target.value)}
                  required
                  placeholder="Your organization"
                />
                <FieldError
                  id="organization"
                  message={validation.errors.organization}
                />
              </div>
            </>
          )}
          {error && (
            <p
              role="alert"
              className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-sm leading-relaxed text-destructive"
            >
              {error}
            </p>
          )}
          <Button variant="default" size="default" type="submit">
            {mode === 'login' ? 'Sign in' : 'Create workspace'}
          </Button>
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 text-sm text-muted-foreground">
            {mode === 'login' ? (
              <>
                New to Pactly?{' '}
                <Button
                  type="button"
                  variant="link"
                  size="default"
                  onClick={() => {
                    validation.clear()
                    setMode('register')
                    setError('')
                  }}
                >
                  Create an account
                </Button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <Button
                  type="button"
                  variant="link"
                  size="default"
                  onClick={() => {
                    validation.clear()
                    setMode('login')
                    setError('')
                  }}
                >
                  Sign in
                </Button>
              </>
            )}
          </div>
          <div className="flex justify-center">
            <Button
              type="button"
              variant="link"
              size="default"
              onClick={() => {
                validation.clear()
                setMode('invite')
                setError('')
              }}
            >
              Have an invitation?
            </Button>
          </div>
        </form>
      )}
    </AuthCard>
  )
}
