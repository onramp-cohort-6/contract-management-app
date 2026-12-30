import { createTransport } from './api/transport'
import { authEndpoints } from './api/auth'
import { organizationsEndpoints } from './api/organizations'
import { membersEndpoints } from './api/members'
import { invitationsEndpoints } from './api/invitations'
import { contractsEndpoints } from './api/contracts'
import { templatesEndpoints } from './api/templates'
export {
  ApiError,
  errorMessage,
  isTerminalOrganizationCreationError,
} from './api/errors'
export function createApiClient(url: string, send: typeof fetch = fetch) {
  const { origin, request, respond } = createTransport(url, send)
  return {
    origin,
    ...authEndpoints(request),
    ...organizationsEndpoints(request),
    ...membersEndpoints(request),
    ...invitationsEndpoints(request),
    ...contractsEndpoints(request, respond),
    ...templatesEndpoints(request, respond),
  }
}
