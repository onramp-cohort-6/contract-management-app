import { format, addDays, differenceInCalendarDays, parseISO } from 'date-fns'
import type {
  Contract,
  Member,
  Organization,
  Processing,
  Status,
  Template,
} from '@/lib/demo-models'

export type {
  Contract,
  Organization,
  Processing,
  Role,
  Status,
  Template,
} from '@/lib/demo-models'

export const dateFromNow = (days: number) =>
  format(addDays(new Date(), days), 'yyyy-MM-dd')

export const formatDate = (date: string) =>
  date
    ? parseISO(date).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '?'

export const daysUntil = (date: string, now = new Date()) =>
  date ? differenceInCalendarDays(parseISO(date), now) : null

const rows: [string, string, Status, number, string[], Processing, string][] = [
  [
    'Software Development Agreement',
    'Acme Technologies',
    'Active',
    12,
    ['Services', 'Technology'],
    'Completed',
    '48,000',
  ],
  [
    'Marketing Retainer Agreement',
    'Northstar Studio',
    'Active',
    24,
    ['Marketing', 'Retainer'],
    'Completed',
    '36,000',
  ],
  [
    'Office Lease Agreement',
    'Westbrook Properties',
    'Active',
    28,
    ['Real estate'],
    'Completed',
    '72,000',
  ],
  [
    'Consulting Agreement',
    'Meridian Partners',
    'Active',
    43,
    ['Consulting', 'Services'],
    'Completed',
    '24,000',
  ],
  [
    'Non-Disclosure Agreement',
    'Pine & Co.',
    'Active',
    67,
    ['Confidentiality'],
    'Completed',
    '',
  ],
  [
    'Supplier Agreement',
    'Atlas Supply Co.',
    'Active',
    90,
    ['Vendor', 'Operations'],
    'Completed',
    '18,500',
  ],
  [
    'Freelance Services Agreement',
    'Jordan Lee',
    'Active',
    120,
    ['Freelance', 'Services'],
    'Completed',
    '12,000',
  ],
  [
    'Software Licensing Agreement',
    'Cloudline Software',
    'Active',
    180,
    ['Technology', 'License'],
    'Completed',
    '9,600',
  ],
  [
    'Employment Agreement',
    'Morgan Bennett',
    'Active',
    240,
    ['People'],
    'Completed',
    '',
  ],
  [
    'Professional Services Agreement',
    'Brightside Digital',
    'Draft',
    150,
    ['Services'],
    'Processing',
    '28,000',
  ],
  [
    'Data Processing Agreement',
    'Harbor Analytics',
    'Draft',
    200,
    ['Privacy'],
    'Pending',
    '',
  ],
  [
    'Master Services Agreement',
    'Evergreen Labs',
    'Draft',
    300,
    ['Services'],
    'Failed',
    '52,000',
  ],
  [
    'Independent Contractor Agreement',
    'Taylor Brooks',
    'Expired',
    -18,
    ['Freelance'],
    'Completed',
    '16,000',
  ],
  [
    'Partnership Agreement',
    'Summit Collective',
    'Expired',
    -46,
    ['Partnership'],
    'Completed',
    '',
  ],
  [
    'Maintenance Agreement',
    'Vertex Systems',
    'Terminated',
    -75,
    ['Technology'],
    'Completed',
    '14,400',
  ],
  [
    'Creative Services Agreement',
    'Monday Creative',
    'Active',
    340,
    ['Marketing'],
    'Completed',
    '21,000',
  ],
]
const contractText = (
  title: string,
  party: string,
  effective: string,
  expiry: string,
) =>
  `${title.toUpperCase()}\n\nThis agreement is entered into by and between ${party} and the organization.\nEffective date: ${effective}\nExpiry date: ${expiry}\n\n1. SERVICES AND RESPONSIBILITIES\nThe parties agree to provide the services described in the applicable statement of work with reasonable care and professional diligence.\n\n2. PAYMENT TERMS\nFees are payable within 30 days of receipt of an invoice. Any disputed amounts must be identified in writing within 10 business days.\n\n3. TERM AND RENEWAL\nThis agreement will automatically renew for successive one-year terms unless either party provides written notice at least 30 days before the end of the current term.\n\n4. TERMINATION\nEither party may terminate this agreement with 30 days' written notice. Termination does not affect obligations accrued before the termination date.\n\n5. LIABILITY\nEach party remains responsible for losses arising from a material breach. The agreement does not specify a cap on liability.\n\n6. CONFIDENTIALITY\nEach party will protect confidential information and use it only for the purposes of this agreement.`
const contracts: Contract[] = rows.map(
  ([title, counterparty, status, expiry, tags, processing, value], i) => ({
    id: `c${i + 1}`,
    title,
    counterparty,
    status,
    expiry: dateFromNow(expiry),
    effective: dateFromNow(-365 - i * 12),
    value,
    currency: 'USD',
    payment: 'Net 30 days',
    renewal: 'Automatic renewal with 30 days notice',
    tags,
    notes:
      i === 0
        ? 'Primary agreement for the product development engagement. Review renewal terms before the notice period.'
        : '',
    processing,
    updated: dateFromNow(-i - 1),
    text: contractText(
      title,
      counterparty,
      dateFromNow(-365 - i * 12),
      dateFromNow(expiry),
    ),
    fileName: `${title.toLowerCase().replaceAll(' ', '-')}.pdf`,
    history: [
      {
        from: 'Draft',
        to: status,
        by: i % 2 ? 'Daniel Kim' : 'Sarah Mitchell',
        date: dateFromNow(-35 - i),
      },
    ],
    summaryGenerated: processing === 'Completed',
  }),
)
const templates: Template[] = [
  {
    id: 't1',
    name: 'Master Services Agreement',
    description: 'Standard terms for ongoing client service engagements.',
    updated: dateFromNow(-5),
    text: 'Standard payment: Net 30 days. Liability capped at fees paid. Renewal requires mutual written agreement.',
  },
  {
    id: 't2',
    name: 'Non-Disclosure Agreement',
    description: 'Mutual confidentiality terms for business relationships.',
    updated: dateFromNow(-17),
    text: 'Confidential information is protected for two years. Mutual termination with written notice.',
  },
  {
    id: 't3',
    name: 'Independent Contractor Agreement',
    description: 'Baseline terms for independent contractors and freelancers.',
    updated: dateFromNow(-32),
    text: 'Payment due within 30 days. Either party may terminate with 30 days written notice.',
  },
]
const members: Member[] = [
  {
    id: 'm1',
    name: 'Sarah Mitchell',
    email: 'sarah@northstar.com',
    role: 'Owner',
    joined: '2024-03-12',
  },
  {
    id: 'm2',
    name: 'Daniel Kim',
    email: 'daniel@northstar.com',
    role: 'Editor',
    joined: '2024-05-08',
  },
  {
    id: 'm3',
    name: 'Olivia Chen',
    email: 'olivia@northstar.com',
    role: 'Editor',
    joined: '2024-07-21',
  },
  {
    id: 'm4',
    name: 'Alex Rivera',
    email: 'alex@northstar.com',
    role: 'Viewer',
    joined: '2025-01-14',
  },
]
export const initialOrganizations: Organization[] = [
  {
    id: 'o1',
    name: 'Northstar Studio',
    description: 'A creative team building thoughtful digital experiences.',
    contracts,
    templates,
    members,
    invitations: [
      {
        id: 'i1',
        email: 'jamie@northstar.com',
        role: 'Editor',
        status: 'Pending',
        expiry: dateFromNow(6),
      },
      {
        id: 'i2',
        email: 'sam@northstar.com',
        role: 'Viewer',
        status: 'Expired',
        expiry: dateFromNow(-4),
      },
    ],
  },
  {
    id: 'o2',
    name: 'Harbor & Co.',
    description: 'Independent consulting and operations.',
    contracts: contracts.slice(3, 7).map((c, i) => ({ ...c, id: `h${i}` })),
    templates: templates.slice(0, 2),
    members: [
      {
        id: 'hm1',
        name: 'Sarah Mitchell',
        email: 'sarah@harbor.co',
        role: 'Owner',
        joined: '2024-06-01',
      },
      {
        id: 'hm2',
        name: 'Emma Wilson',
        email: 'emma@harbor.co',
        role: 'Viewer',
        joined: '2025-02-04',
      },
    ],
    invitations: [],
  },
]
export const emptyContract = (): Contract => ({
  id: `c${Date.now()}`,
  title: '',
  counterparty: '',
  status: 'Draft',
  expiry: '',
  effective: '',
  value: '',
  currency: 'USD',
  payment: '',
  renewal: '',
  tags: [],
  notes: '',
  processing: 'Pending',
  updated: dateFromNow(0),
  text: '',
  history: [],
  summaryGenerated: false,
})
export const today = () => dateFromNow(0)
