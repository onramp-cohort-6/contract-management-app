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
import { formatDate, today } from '@/lib/demo-data'
import type { Organization } from '@/lib/demo-models'

export function InvitationTable({
  invitations,
  owner,
  onRevoke,
}: {
  invitations: Organization['invitations']
  owner: boolean
  onRevoke: (id: string) => void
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
        {invitations.map((i) => {
          const status =
            i.status === 'Pending' && i.expiry < today() ? 'Expired' : i.status
          return (
            <TableRow key={i.id} role="row">
              <TableCell role="cell">{i.email}</TableCell>
              <TableCell role="cell">{i.role}</TableCell>
              <TableCell role="cell">
                <Badge value={status} />
              </TableCell>
              <TableCell role="cell">{formatDate(i.expiry)}</TableCell>
              <TableCell role="cell">
                {owner && status === 'Pending' && (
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
          )
        })}
      </TableBody>
    </Table>
  )
}
