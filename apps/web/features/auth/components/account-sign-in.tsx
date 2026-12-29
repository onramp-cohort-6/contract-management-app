'use client'
import { FieldError, fieldErrorProps } from '@/components/field-error'

import {
  useAccountSignIn,
  type AccountSignInProps,
} from '../use-account-sign-in'
import { PasswordInput } from './password-input'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { fieldClass } from '@/components/layout-classes'
import { AuthCard } from './auth-card'

export function AccountSignIn({
  api,
  onLogin,
  notice,
  onRetryLogout,
  onRegisterInvitation,
}: AccountSignInProps) {
  const {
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
  } = useAccountSignIn({ api, onLogin, onRegisterInvitation })
  const showPasswordHelp = choosingPassword && !validation.errors.password
  return (
    <AuthCard
      title={
        stage === 'login'
          ? 'Welcome back'
          : stage === 'request'
            ? 'Create your workspace'
            : stage === 'invitation'
              ? 'Join a workspace'
              : 'Verify your email'
      }
      description={
        stage === 'login'
          ? 'Sign in to your Pactly account.'
          : stage === 'request'
            ? 'We’ll send a code to verify your email address.'
            : stage === 'invitation'
              ? 'New recipients can create an account with an invitation code. If you already have an account, sign in first to accept it.'
              : 'Enter the code from your email and choose a password for your account.'
      }
      footer={
        <a
          className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:underline"
          href="/dashboard?mode=demo"
        >
          Open demo workspace
        </a>
      }
    >
      {(notice || message) && (
        <p
          role="status"
          className="rounded-lg border border-border bg-muted/45 px-3 py-2.5 text-sm leading-relaxed text-muted-foreground"
        >
          {message || notice}
        </p>
      )}
      {onRetryLogout && (
        <Button
          className="justify-self-start"
          variant="outline"
          onClick={onRetryLogout}
        >
          Retry sign out
        </Button>
      )}
      <form
        key={stage}
        noValidate
        onChange={validation.revalidate}
        onSubmit={submit}
      >
        <fieldset disabled={busy} className="grid min-w-0 gap-4">
          {!choosingPassword ? (
            <div className={fieldClass}>
              <Label htmlFor="account-email">Email address</Label>
              <Input
                {...fieldErrorProps('account-email', validation.errors.email)}
                id="account-email"
                name="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@company.com"
              />
              <FieldError
                id="account-email"
                message={validation.errors.email}
              />
            </div>
          ) : (
            <>
              {stage === 'verify' && (
                <p className="min-w-0 text-sm font-medium text-muted-foreground">
                  {email}
                </p>
              )}
              <div className={fieldClass}>
                <Label htmlFor="account-token">
                  {stage === 'invitation'
                    ? 'Invitation code'
                    : 'Verification code'}
                </Label>
                <Input
                  {...fieldErrorProps('account-token', validation.errors.token)}
                  id="account-token"
                  name="token"
                  autoComplete="one-time-code"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={64}
                  required
                />
                <FieldError
                  id="account-token"
                  message={validation.errors.token}
                />
              </div>
              <div className={fieldClass}>
                <Label htmlFor="account-name">Full name</Label>
                <Input
                  {...fieldErrorProps('account-name', validation.errors.name)}
                  id="account-name"
                  name="name"
                  autoComplete="name"
                  required
                  maxLength={200}
                />
                <FieldError
                  id="account-name"
                  message={validation.errors.name}
                />
              </div>
              {stage === 'verify' && (
                <div className={fieldClass}>
                  <Label htmlFor="account-organization">
                    Organization name
                  </Label>
                  <Input
                    {...fieldErrorProps(
                      'account-organization',
                      validation.errors.organization,
                    )}
                    id="account-organization"
                    name="organization"
                    required
                    maxLength={200}
                  />
                  <FieldError
                    id="account-organization"
                    message={validation.errors.organization}
                  />
                </div>
              )}
            </>
          )}
          {stage !== 'request' && (
            <div className={fieldClass}>
              <Label htmlFor="account-password">Password</Label>
              <PasswordInput
                {...fieldErrorProps(
                  'account-password',
                  validation.errors.password,
                  showPasswordHelp ? 'account-password-help' : undefined,
                )}
                id="account-password"
                name="password"
                visible={show}
                onToggle={() => setShow(!show)}
                autoComplete={
                  stage === 'login' ? 'current-password' : 'new-password'
                }
                required
                value={password}
                minLength={choosingPassword ? 15 : undefined}
                maxLength={1024}
                onChange={(event) => setPassword(event.target.value)}
              />
              <FieldError
                id="account-password"
                message={validation.errors.password}
              />
              {showPasswordHelp && (
                <p
                  id="account-password-help"
                  className="text-xs text-muted-foreground"
                >
                  Use at least 15 characters.
                </p>
              )}
            </div>
          )}
          {choosingPassword && (
            <div className={fieldClass}>
              <Label htmlFor="account-confirm">Confirm password</Label>
              <Input
                {...fieldErrorProps(
                  'account-confirm',
                  validation.errors.confirm,
                )}
                id="account-confirm"
                name="confirm"
                type="password"
                autoComplete="new-password"
                required
              />
              <FieldError
                id="account-confirm"
                message={validation.errors.confirm}
              />
            </div>
          )}
        </fieldset>
        {error && (
          <p
            role="alert"
            className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-sm leading-relaxed text-destructive"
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
                : stage === 'invitation'
                  ? 'Join workspace'
                  : 'Create workspace'}
        </Button>
      </form>
      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2.5">
        {stage === 'login' ? (
          <>
            <Button
              type="button"
              variant="link"
              disabled={busy}
              onClick={() => changeStage('request')}
            >
              Create an account
            </Button>
            <Button
              type="button"
              variant="link"
              disabled={busy}
              onClick={() => changeStage('invitation')}
            >
              I have an invitation
            </Button>
          </>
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
    </AuthCard>
  )
}
