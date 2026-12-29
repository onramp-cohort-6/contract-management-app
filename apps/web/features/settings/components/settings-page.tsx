'use client'
import { updateOrganizationRequestSchema } from '@pactly/contracts'
import { z } from 'zod'
import {
  FieldError,
  fieldErrorProps,
  useFieldValidation,
} from '@/components/field-error'
import { pageHeadingClass, fieldClass } from '@/components/layout-classes'
import { Card } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import { useRef, useState } from 'react'
import { Check, Building2, UserRound } from 'lucide-react'
import type { Organization, Role } from '@/lib/demo-models'
import { errorMessage } from '@/lib/api-client'
import {
  organizationChanges,
  type OrganizationDraft,
} from '../organization-draft'

type SettingsTab = 'Organization' | 'Personal'

export function SettingsPage({
  org,
  role,
  profileName,
  profileEmail,
  tab,
  onTabChange,
  onSaveOrganization,
  onSaveProfile,
  profileEmailConflict,
}: {
  org: Pick<Organization, 'name' | 'description'> & {
    members?: readonly unknown[]
  }
  role: Role
  profileName: string
  profileEmail: string
  tab: SettingsTab
  onTabChange: (tab: SettingsTab) => void
  onSaveOrganization: (
    changes: OrganizationDraft,
  ) => string | undefined | Promise<string | undefined>
  profileEmailConflict?: (email: string) => string | undefined
  onSaveProfile?: (name: string, email: string) => string | undefined
}) {
  const [draft, setDraft] = useState<OrganizationDraft>({})
  const orgName = draft.name ?? org.name
  const description = draft.description ?? org.description
  const changes = organizationChanges(org, draft)
  const [name, setName] = useState(profileName)
  const [email, setEmail] = useState(profileEmail)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const organization = tab === 'Organization'
  const dirty = organization
    ? changes.name !== undefined || changes.description !== undefined
    : name !== profileName || email !== profileEmail
  const editable = organization ? role === 'Owner' : Boolean(onSaveProfile)
  const validation = useFieldValidation((data) => {
    const errors: Record<string, string | undefined> = {}
    const name = String(data.get('name') ?? '')
    if (organization && !onSaveProfile) {
      const parsed = updateOrganizationRequestSchema.safeParse(
        organizationChanges(org, {
          name,
          description: String(data.get('description') ?? ''),
        }),
      )
      if (!parsed.success)
        for (const issue of parsed.error.issues) {
          const key = String(issue.path[0])
          if (issue.path.length) errors[key] ??= issue.message
        }
    } else {
      if (!name.trim())
        errors.name = organization
          ? 'Enter an organization name.'
          : 'Enter your full name.'
      if (!organization) {
        const email = String(data.get('email') ?? '').trim()
        errors.email = z.email().safeParse(email).success
          ? profileEmailConflict?.(email)
          : 'Enter a valid email address.'
      }
    }
    return errors
  })
  const identity = organization ? org.name : profileName
  const initials = identity
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
  const reset = () => {
    validation.clear()
    if (organization) {
      setDraft({})
    } else {
      setName(profileName)
      setEmail(profileEmail)
    }
    setSaved(false)
    setError('')
  }
  const changeTab = (next: SettingsTab) => {
    validation.clear()
    onTabChange(next)
    setSaved(false)
    setError('')
  }

  return (
    <div className="settings-page mx-auto w-full max-w-[1100px]">
      <div className={`${pageHeadingClass}`}>
        <div>
          <h1>Settings</h1>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
            Manage your workspace and account preferences.
          </p>
        </div>
      </div>
      <Tabs
        value={tab}
        onValueChange={(next) => {
          if (next === 'Organization' || next === 'Personal') changeTab(next)
        }}
      >
        <TabsList aria-label="Settings sections">
          {(['Organization', 'Personal'] as const).map((item) => (
            <TabsTrigger key={item} value={item} disabled={busy}>
              {item}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={tab}>
          <Card className="settings-panel">
            <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-6 sm:px-7">
              <div>
                <p className="mb-1.5 text-[10px] font-semibold tracking-widest text-primary">
                  {organization ? 'WORKSPACE' : 'YOUR ACCOUNT'}
                </p>
                <h2 className="text-lg font-semibold tracking-tight">
                  {organization
                    ? 'Organization settings'
                    : 'Personal information'}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {organization
                    ? 'Manage how your workspace appears to your team.'
                    : 'Manage the details associated with your profile.'}
                </p>
              </div>
              <span
                className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-primary"
                aria-hidden="true"
              >
                {organization ? (
                  <Building2 size={20} />
                ) : (
                  <UserRound size={20} />
                )}
              </span>
            </div>
            <form
              noValidate
              onChange={validation.revalidate}
              onSubmit={async (event) => {
                event.preventDefault()
                if (!editable || !dirty || submitting.current) return
                if (!validation.check(event.currentTarget)) return
                submitting.current = true
                setBusy(true)
                let issue
                try {
                  issue = await (organization
                    ? onSaveOrganization(changes)
                    : onSaveProfile?.(name, email))
                } catch (cause) {
                  issue = errorMessage(cause)
                } finally {
                  submitting.current = false
                  setBusy(false)
                }
                if (issue) {
                  setSaved(false)
                  setError(issue)
                  return
                }
                if (organization) {
                  setDraft({})
                } else {
                  setName(name.trim())
                  setEmail(email.trim().toLowerCase())
                }
                setError('')
                setSaved(true)
              }}
            >
              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] [overflow-wrap:anywhere] [&>*]:min-w-0 @min-[720px]/workspace:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] @min-[720px]/workspace:gap-9 gap-6 px-5 py-5 sm:px-7 sm:py-6">
                <div className="min-w-0 space-y-2.5 text-sm [&_h3]:font-semibold [&_p]:text-muted-foreground [&_p]:leading-relaxed">
                  <h3>
                    {organization ? 'Workspace identity' : 'Profile identity'}
                  </h3>
                  <p>
                    {organization
                      ? 'These details help members recognize this workspace.'
                      : 'Your name and email are shown across your workspace.'}
                  </p>
                  <div className="flex min-w-0 items-center gap-3 rounded-lg border border-border bg-muted/30 p-4 [&_div]:min-w-0 [&_div]:[overflow-wrap:anywhere] [&_strong]:block [&_strong]:font-semibold [&_div>span]:block [&_div>span]:text-xs [&_div>span]:text-muted-foreground">
                    <span
                      className={
                        organization
                          ? 'grid size-12 shrink-0 place-items-center rounded-lg bg-accent text-base font-semibold text-primary'
                          : 'grid size-12 shrink-0 place-items-center rounded-full bg-[#e4e9f3] text-base font-semibold text-[#465b81]'
                      }
                    >
                      {initials || '—'}
                    </span>
                    <div>
                      <strong>{identity}</strong>
                      {organization ? (
                        org.members && (
                          <span>{org.members.length} workspace members</span>
                        )
                      ) : (
                        <span>{profileEmail}</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex min-w-0 flex-col gap-5">
                  <div className={`${fieldClass}`}>
                    <Label htmlFor={organization ? 'org-name' : 'profile-name'}>
                      {organization ? 'Organization name' : 'Full name'}
                    </Label>
                    <Input
                      id={organization ? 'org-name' : 'profile-name'}
                      name="name"
                      {...fieldErrorProps(
                        organization ? 'org-name' : 'profile-name',
                        validation.errors.name,
                      )}
                      value={organization ? orgName : name}
                      readOnly={!editable}
                      disabled={busy}
                      required
                      onChange={(event) => {
                        setSaved(false)
                        setError('')
                        if (organization) {
                          const value = event.target.value
                          setDraft((draft) => ({
                            ...draft,
                            name: value === org.name ? undefined : value,
                          }))
                        } else {
                          setName(event.target.value)
                        }
                      }}
                    />
                    <FieldError
                      id={organization ? 'org-name' : 'profile-name'}
                      message={validation.errors.name}
                    />
                  </div>
                  <div className={`${fieldClass}`}>
                    {organization ? (
                      <>
                        <Label htmlFor="org-desc">Description</Label>
                        <Textarea
                          {...fieldErrorProps(
                            'org-desc',
                            validation.errors.description,
                          )}
                          id="org-desc"
                          name="description"
                          rows={3}
                          value={description}
                          readOnly={!editable}
                          disabled={busy}
                          onChange={(event) => {
                            const value = event.target.value
                            setDraft((draft) => ({
                              ...draft,
                              description:
                                value === org.description ? undefined : value,
                            }))
                            setSaved(false)
                            setError('')
                          }}
                        />
                        <FieldError
                          id="org-desc"
                          message={validation.errors.description}
                        />
                      </>
                    ) : (
                      <>
                        <Label htmlFor="profile-email">Email address</Label>
                        <Input
                          {...fieldErrorProps(
                            'profile-email',
                            validation.errors.email,
                          )}
                          id="profile-email"
                          name="email"
                          type="email"
                          value={email}
                          required
                          readOnly={!editable}
                          disabled={busy}
                          onChange={(event) => {
                            setEmail(event.target.value)
                            setSaved(false)
                            setError('')
                          }}
                        />
                        <FieldError
                          id="profile-email"
                          message={validation.errors.email}
                        />
                      </>
                    )}
                  </div>
                  {!editable && (
                    <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
                      {organization
                        ? 'Only owners can edit organization settings.'
                        : 'Personal profile editing is unavailable in account mode.'}
                    </p>
                  )}
                  {error && (
                    <p
                      className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-sm leading-relaxed text-destructive"
                      role="alert"
                    >
                      {error}
                    </p>
                  )}
                </div>
              </div>
              {editable && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border bg-muted/30 px-5 py-4 sm:px-7">
                  <span
                    className="flex w-full items-center gap-1.5 text-xs text-muted-foreground sm:mr-auto sm:w-auto"
                    role="status"
                  >
                    {dirty ? (
                      'You have unsaved changes'
                    ) : saved ? (
                      <>
                        <Check size={15} /> Changes saved
                      </>
                    ) : (
                      'No unsaved changes'
                    )}
                  </span>
                  <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto [&_button]:min-w-0 [&_button]:whitespace-normal">
                    <Button
                      type="button"
                      variant="outline"
                      size="default"
                      onClick={reset}
                      disabled={!dirty || !editable || busy}
                    >
                      Discard changes
                    </Button>
                    <Button
                      variant="default"
                      size="default"
                      type="submit"
                      disabled={!editable || busy || !dirty}
                    >
                      {busy ? 'Saving…' : 'Save changes'}
                    </Button>
                  </div>
                </div>
              )}
            </form>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
