'use client'
import { fieldClass, calloutClass } from '@/components/layout-classes'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useState } from 'react'
import { Eye, EyeOff, Layers } from 'lucide-react'
import { type Organization, today } from '@/lib/demo-data'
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
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-8">
      <div className="w-full max-w-[440px] rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8 [&_form>.button]:mt-5 [&_form>.button]:w-full [&_.field]:mt-4">
        <div className="mb-[30px] flex shrink-0 items-center gap-2.5 text-xl font-bold tracking-tight">
          <span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-primary text-white">
            <Layers size={17} />
          </span>{' '}
          pactly
          <span className="ml-auto text-[10px] font-semibold tracking-wide text-muted-foreground">
            DEMO WORKSPACE
          </span>
        </div>
        <h1>
          {mode === 'login'
            ? 'Welcome back'
            : mode === 'register'
              ? 'Create your workspace'
              : 'You’re invited'}
        </h1>
        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
          {mode === 'login'
            ? 'Sign in to the demo workspace. Use a sample password.'
            : mode === 'register'
              ? 'Create a demo workspace. Use a sample password.'
              : 'Choose a demo invitation to join a workspace.'}
        </p>
        {mode === 'invite' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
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
              <div className={`${calloutClass} mt-5`}>
                Invited to {chosen.organization.name} as{' '}
                {chosen.invitation.role}.{' '}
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
                id="invite-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="Your name"
              />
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
              disabled={!valid || !name.trim()}
            >
              Accept invitation &amp; sign in
            </Button>
            <Button
              type="button"
              variant="outline"
              size="default"
              onClick={() => {
                setMode('register')
                setError('')
              }}
            >
              Create a new account
            </Button>
            <div className="mt-4 text-center text-xs text-muted-foreground [&_.button]:inline">
              <Button
                type="button"
                variant="link"
                size="default"
                onClick={() => {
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
            onSubmit={(e) => {
              e.preventDefault()
              if (mode === 'register' && password !== confirm) {
                setError('Passwords do not match.')
                return
              }
              if (password.length < 6) {
                setError('Password must be at least 6 characters.')
                return
              }
              if (mode === 'register' && (!name.trim() || !org.trim())) {
                setError('Enter your name and workspace name.')
                return
              }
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
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  placeholder="Your name"
                />
              </div>
            )}
            <div className={`${fieldClass}`}>
              <Label htmlFor="email">Email address</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="you@company.com"
              />
            </div>
            <div className={`${fieldClass}`}>
              <Label htmlFor="password">Password</Label>
              <div className="relative flex min-w-0 items-center gap-1">
                <Input
                  id="password"
                  type={show ? 'text' : 'password'}
                  autoComplete={
                    mode === 'login' ? 'current-password' : 'new-password'
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder="Enter your password"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-lg"
                  className="icon-button inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-primary"
                  aria-label={show ? 'Hide password' : 'Show password'}
                  onClick={() => setShow(!show)}
                >
                  {show ? <EyeOff size={16} /> : <Eye size={16} />}
                </Button>
              </div>
            </div>
            {mode === 'register' && (
              <>
                <div className={`${fieldClass}`}>
                  <Label htmlFor="confirm">Confirm password</Label>
                  <Input
                    id="confirm"
                    type="password"
                    autoComplete="new-password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    required
                  />
                </div>
                <div className={`${fieldClass}`}>
                  <Label htmlFor="organization">Organization name</Label>
                  <Input
                    id="organization"
                    value={org}
                    onChange={(e) => setOrg(e.target.value)}
                    required
                    placeholder="Your organization"
                  />
                </div>
              </>
            )}
            {error && (
              <p
                role="alert"
                className="mt-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-700"
              >
                {error}
              </p>
            )}
            <Button variant="default" size="default" type="submit">
              {mode === 'login' ? 'Sign in' : 'Create workspace'}
            </Button>
            <div className="mt-4 text-center text-xs text-muted-foreground [&_.button]:inline">
              {mode === 'login' ? (
                <>
                  New to Pactly?{' '}
                  <Button
                    type="button"
                    variant="link"
                    size="default"
                    onClick={() => {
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
                      setMode('login')
                      setError('')
                    }}
                  >
                    Sign in
                  </Button>
                </>
              )}
            </div>
            <div className="mt-4 text-center text-xs text-muted-foreground [&_.button]:inline">
              <Button
                type="button"
                variant="link"
                size="default"
                onClick={() => {
                  setMode('invite')
                  setError('')
                }}
              >
                Have an invitation?
              </Button>
            </div>
          </form>
        )}
      </div>
    </main>
  )
}
