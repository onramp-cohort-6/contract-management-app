import {
  createOrganizationIntentSchema,
  type CreateOrganizationIntent,
} from '@pactly/contracts'
import { ApiError, isTerminalOrganizationCreationError } from '@/lib/api-client'

export function readOrganizationIntent(key: string) {
  try {
    const raw = sessionStorage.getItem(key)
    return raw === null
      ? undefined
      : createOrganizationIntentSchema.parse(JSON.parse(raw))
  } catch {
    throw new ApiError(
      'The saved organization request could not be read. Check your workspaces before trying again.',
    )
  }
}

export async function createOrganization(
  key: string,
  name: string,
  pending: CreateOrganizationIntent | undefined,
  create: (input: CreateOrganizationIntent) => Promise<string>,
  onPending: (input: CreateOrganizationIntent | undefined) => void,
) {
  const previous = readOrganizationIntent(key)
  const input =
    pending ??
    createOrganizationIntentSchema.safeParse({
      name,
      requestId: crypto.randomUUID(),
    }).data
  if (!input) throw new ApiError('Enter a valid organization name.')
  if (
    previous &&
    (previous.requestId !== input.requestId ||
      previous.name !== input.name ||
      previous.description !== input.description)
  ) {
    onPending(previous)
    throw new ApiError('Reopen the saved organization request before retrying.')
  }
  sessionStorage.setItem(key, JSON.stringify(input))
  onPending(input)
  const requestId = input.requestId
  function release() {
    try {
      const stored = readOrganizationIntent(key)
      if (stored?.requestId === requestId) sessionStorage.removeItem(key)
      onPending(stored?.requestId === requestId ? undefined : stored)
    } catch {
      // Preserve the API outcome and leave unreadable storage intact.
    }
  }
  try {
    const id = await create(input)
    release()
    return id
  } catch (error) {
    if (isTerminalOrganizationCreationError(error)) release()
    throw error
  }
}

export function organizationCreationDestination(
  startUrl: string,
  currentUrl: URL,
) {
  if (currentUrl.href === startUrl && currentUrl.pathname !== '/dashboard')
    return '/dashboard'
}
