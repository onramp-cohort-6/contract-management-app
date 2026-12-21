import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from '@/components/ui/table'
import { Badge } from '@/components/badge'
import { RowActions } from '@/components/row-actions'
import { formatDate } from '@/lib/demo-data'
import type { Organization } from '@/lib/demo-models'

type DemoInvitation = Organization['invitations'][number]
export type InvitationRow = Omit<DemoInvitation, 'status'> & {
  status: DemoInvitation['status'] | 'Revoked'
}

export function InvitationTable({
  invitations,
  owner,
  onRevoke,
  busy,
}: {
  invitations: InvitationRow[]
  owner: boolean
  onRevoke: (id: string) => void
  busy?: boolean
}) {
  return (
    <Table role="table" aria-label="Invitations">
      <TableHeader role="rowgroup">
        <TableRow role="row">
          <TableHead scope="col" role="columnheader">
            Invited email
          </TableHead>
          <TableHead scope="col" role="columnheader">
            Role
          </TableHead>
          <TableHead scope="col" role="columnheader">
            Status
          </TableHead>
          <TableHead scope="col" role="columnheader">
            Expires
          </TableHead>
          <TableHead scope="col" role="columnheader">
            Actions
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody role="rowgroup">
        {invitations.map((i) => (
          <TableRow key={i.id} role="row">
            <TableCell role="cell">{i.email}</TableCell>
            <TableCell role="cell">{i.role}</TableCell>
            <TableCell role="cell">
              <Badge value={i.status} />
            </TableCell>
            <TableCell role="cell">{formatDate(i.expiry)}</TableCell>
            <TableCell role="cell">
              {owner && !busy && i.status === 'Pending' && (
                <RowActions
                  label={`Actions for ${i.email}`}
                  actions={[
                    {
                      label: 'Revoke invitation',
                      destructive: true,
                      onClick: () => onRevoke(i.id),
                    },
                  ]}
                />
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
