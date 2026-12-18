'use client'
import { pageHeadingClass, fieldClass } from '@/components/layout-classes'
import { Card } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import { useState } from 'react'
import { Check, Building2, UserRound } from 'lucide-react'
import type { Organization, Role } from '@/lib/demo-data'

export type SettingsTab = 'Organization' | 'Personal'

export function SettingsPage({
  org,
  role,
  profileName,
  profileEmail,
  tab,
  onTabChange,
  onSaveOrganization,
  onSaveProfile,
}: {
  org: Organization
  role: Role
  profileName: string
  profileEmail: string
  tab: SettingsTab
  onTabChange: (tab: SettingsTab) => void
  onSaveOrganization: (name: string, description: string) => string | undefined
  onSaveProfile: (name: string, email: string) => string | undefined
}) {
  const [orgName, setOrgName] = useState(org.name)
  const [description, setDescription] = useState(org.description)
  const [name, setName] = useState(profileName)
  const [email, setEmail] = useState(profileEmail)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const organization = tab === 'Organization'
  const dirty = organization
    ? orgName !== org.name || description !== org.description
    : name !== profileName || email !== profileEmail
  const editable = !organization || role === 'Owner'
  const identity = organization ? org.name : profileName
  const initials = identity
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
  const reset = () => {
    if (organization) {
      setOrgName(org.name)
      setDescription(org.description)
    } else {
      setName(profileName)
      setEmail(profileEmail)
    }
    setSaved(false)
    setError('')
  }
  const changeTab = (next: SettingsTab) => {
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
            <TabsTrigger key={item} value={item}>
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
              onSubmit={(event) => {
                event.preventDefault()
                if (!editable || !dirty) return
                const issue = organization
                  ? onSaveOrganization(orgName, description)
                  : onSaveProfile(name, email)
                if (issue) {
                  setSaved(false)
                  setError(issue)
                  return
                }
                if (organization) {
                  setOrgName(orgName.trim())
                } else {
                  setName(name.trim())
                  setEmail(email.trim().toLowerCase())
                }
                setError('')
                setSaved(true)
              }}
            >
              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] [overflow-wrap:anywhere] [&>*]:min-w-0 @min-[720px]/workspace:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] @min-[720px]/workspace:gap-9 min-w-0 gap-6 px-5 py-6 sm:px-7">
                <div className="min-w-0 space-y-1.5 text-sm [&_h3]:font-semibold [&_p]:text-muted-foreground [&_p]:leading-relaxed">
                  <h3>
                    {organization ? 'Workspace identity' : 'Profile identity'}
                  </h3>
                  <p>
                    {organization
                      ? 'These details help members recognize this workspace.'
                      : 'Your name and email are shown across your workspace.'}
                  </p>
                </div>
                <div className="flex min-w-0 flex-col gap-5">
                  <div className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-muted/40 p-4 [&_div]:min-w-0 [&_div]:[overflow-wrap:anywhere] [&_strong]:block [&_strong]:font-semibold [&_div>span]:block [&_div>span]:text-xs [&_div>span]:text-muted-foreground">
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
                      <span>
                        {organization
                          ? `${org.members.length} workspace members`
                          : profileEmail}
                      </span>
                    </div>
                  </div>
                  <div className={`${fieldClass}`}>
                    <Label htmlFor={organization ? 'org-name' : 'profile-name'}>
                      {organization ? 'Organization name' : 'Full name'}
                    </Label>
                    <Input
                      id={organization ? 'org-name' : 'profile-name'}
                      value={organization ? orgName : name}
                      disabled={!editable}
                      required
                      onChange={(event) => {
                        setSaved(false)
                        setError('')
                        if (organization) {
                          setOrgName(event.target.value)
                        } else {
                          setName(event.target.value)
                        }
                      }}
                    />
                  </div>
                  <div className={`${fieldClass}`}>
                    {organization ? (
                      <>
                        <Label htmlFor="org-desc">Description</Label>
                        <Textarea
                          id="org-desc"
                          rows={3}
                          value={description}
                          disabled={!editable}
                          onChange={(event) => {
                            setDescription(event.target.value)
                            setSaved(false)
                            setError('')
                          }}
                        />
                      </>
                    ) : (
                      <>
                        <Label htmlFor="profile-email">Email address</Label>
                        <Input
                          id="profile-email"
                          type="email"
                          value={email}
                          required
                          onChange={(event) => {
                            setEmail(event.target.value)
                            setSaved(false)
                            setError('')
                          }}
                        />
                      </>
                    )}
                  </div>
                  {!editable && (
                    <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
                      Only owners can edit organization settings.
                    </p>
                  )}
                  {error && (
                    <p className="text-sm text-rose-700" role="alert">
                      {error}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border bg-muted/30 px-5 py-4 sm:px-7">
                <span
                  className="mr-auto flex items-center gap-1.5 text-xs text-muted-foreground"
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
                <Button
                  type="button"
                  variant="outline"
                  size="default"
                  onClick={reset}
                  disabled={!dirty || !editable}
                >
                  Discard changes
                </Button>
                <Button
                  variant="default"
                  size="default"
                  type="submit"
                  disabled={
                    !editable ||
                    !dirty ||
                    !(organization ? orgName.trim() : name.trim())
                  }
                >
                  {'Save changes'}
                </Button>
              </div>
            </form>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
