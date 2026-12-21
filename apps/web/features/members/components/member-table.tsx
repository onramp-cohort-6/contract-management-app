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
import { ShieldCheck } from 'lucide-react'
import { PactlySelect } from '@/components/pactly-select'
import { roleSchema, type Member, type Role } from '@/lib/demo-models'

export type MemberRow = Pick<
  Member,
  'id' | 'name' | 'email' | 'role' | 'joined'
>

export function MemberTable({
  members,
  owner,
  onRoleChange,
  onRemove,
  busy,
}: {
  members: MemberRow[]
  owner: boolean
  onRoleChange: (member: MemberRow, role: Role) => void
  onRemove: (id: string) => void
  busy?: boolean
}) {
  const ownerCount = members.filter((member) => member.role === 'Owner').length
  return (
    <Table role="table" aria-label="Workspace members">
      <TableHeader role="rowgroup">
        <TableRow role="row">
          <TableHead scope="col" role="columnheader">
            Member
          </TableHead>
          <TableHead scope="col" role="columnheader">
            Email
          </TableHead>
          <TableHead scope="col" role="columnheader">
            Role
          </TableHead>
          <TableHead scope="col" role="columnheader">
            Date joined
          </TableHead>
          <TableHead scope="col" role="columnheader">
            Actions
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody role="rowgroup">
        {members.map((m) => {
          const protectedOwner = m.role === 'Owner' && ownerCount === 1
          return (
            <TableRow key={m.id} role="row">
              <TableCell role="cell">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="avatar grid size-9 shrink-0 place-items-center rounded-full bg-[#e4e9f3] text-xs font-semibold text-[#465b81]">
                    {m.name
                      .split(' ')
                      .map((x) => x[0])
                      .join('')}
                  </span>
                  <strong className="text-[#455166]">{m.name}</strong>
                </div>
              </TableCell>
              <TableCell role="cell">{m.email}</TableCell>
              <TableCell role="cell">
                {owner ? (
                  <PactlySelect
                    aria-label={`Role for ${m.name}`}
                    value={m.role}
                    disabled={busy}
                    items={roleSchema.options.map((role) => ({
                      value: role,
                      label: role,
                      disabled: protectedOwner && role !== 'Owner',
                    }))}
                    onValueChange={(role) => onRoleChange(m, role)}
                  />
                ) : (
                  <Badge value={m.role} />
                )}
              </TableCell>
              <TableCell role="cell">{formatDate(m.joined)}</TableCell>
              <TableCell role="cell">
                {owner &&
                  (protectedOwner ? (
                    <span
                      className="inline-flex size-9 items-center justify-center text-muted-foreground"
                      title="The last owner cannot be removed"
                      aria-label="Last owner protected"
                    >
                      <ShieldCheck size={15} />
                    </span>
                  ) : (
                    !busy && (
                      <RowActions
                        label={`Actions for ${m.name}`}
                        actions={[
                          {
                            label: 'Remove member',
                            destructive: true,
                            onClick: () => {
                              onRemove(m.id)
                            },
                          },
                        ]}
                      />
                    )
                  ))}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
