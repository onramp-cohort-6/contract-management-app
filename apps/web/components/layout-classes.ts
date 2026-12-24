export const emptyClass =
  'flex min-w-0 flex-col items-center justify-center gap-2 px-5 py-9 text-center text-muted-foreground [&>svg]:size-10 [&>svg]:rounded-xl [&>svg]:bg-accent [&>svg]:p-2.5 [&>svg]:text-primary [&_strong]:text-sm [&_strong]:font-semibold [&_strong]:text-foreground [&_p]:max-w-sm [&_p]:text-[13px] [&_p]:leading-relaxed [&_button]:mt-2'
export const calloutClass =
  'flex min-w-0 items-start gap-2.5 rounded-lg border border-indigo-100 bg-indigo-50/60 p-3.5 text-[13px] leading-relaxed text-indigo-800 [overflow-wrap:anywhere] [&_svg]:mt-[3px]'
export const fieldClass =
  'field flex min-w-0 flex-col gap-1.5 [&_label]:text-xs [&_label]:font-semibold [&_label]:text-foreground [&_small]:text-xs [&_small]:leading-relaxed [&_small]:text-muted-foreground [&_[data-slot=select-trigger]]:w-full max-[520px]:[&_input]:[font-size:16px]! max-[520px]:[&_textarea]:[font-size:16px]!'
export const tableWrapClass =
  'table-wrap max-w-full overflow-x-auto [&_table]:w-full [&_table]:border-collapse [&_table]:text-left [&_table]:text-[13px] [&_:is(th,td)]:border-t [&_:is(th,td)]:border-border/70 [&_:is(th,td)]:px-4 [&_:is(th,td)]:py-3 [&_:is(th,td)]:align-middle [&_th]:bg-muted/50 [&_th]:text-[10px] [&_th]:font-semibold [&_th]:tracking-wider [&_th]:uppercase [&_th]:text-muted-foreground [&_td]:text-(--text-secondary) [&_td]:[overflow-wrap:anywhere] [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-muted/30'
export const pageHeadingClass =
  'mb-6 flex min-w-0 flex-wrap items-center justify-between gap-4 [&>div:first-child]:min-w-0 @max-[460px]/workspace:items-start'
export const modalBodyClass =
  'min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 max-[520px]:p-4'
export const modalFooterClass =
  'flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border bg-muted/30 px-5 py-4 max-[520px]:px-4 max-[520px]:[&_.button]:flex-auto'

const compactHeader = '@max-[760px]/workspace:[&_thead]:sr-only'
const compactCells =
  '@max-[760px]/workspace:[&_td]:flex @max-[760px]/workspace:[&_td]:min-w-0 @max-[760px]/workspace:[&_td]:flex-col @max-[760px]/workspace:[&_td]:items-start @max-[760px]/workspace:[&_td]:gap-1 @max-[760px]/workspace:[&_td]:border-0! @max-[760px]/workspace:[&_td]:p-0! @max-[760px]/workspace:[&_td:not(:first-child,:last-child)]:before:text-[11px] @max-[760px]/workspace:[&_td:not(:first-child,:last-child)]:before:font-semibold @max-[760px]/workspace:[&_td:not(:first-child,:last-child)]:before:text-muted-foreground'
const compactRows =
  '@max-[760px]/workspace:overflow-visible @max-[760px]/workspace:[&_:is(table,tbody)]:block @max-[760px]/workspace:[&_tr]:relative @max-[760px]/workspace:[&_tr]:grid @max-[760px]/workspace:[&_tr]:grid-cols-2 @max-[760px]/workspace:[&_tr]:gap-x-4 @max-[760px]/workspace:[&_tr]:gap-y-3 @max-[760px]/workspace:[&_tr]:border-t @max-[760px]/workspace:[&_tr]:border-border @max-[760px]/workspace:[&_tr]:px-(--space-panel) @max-[760px]/workspace:[&_tr]:py-4'
const compactRecord =
  '@max-[760px]/workspace:[&_td:first-child]:col-span-full @max-[760px]/workspace:[&_td:first-child]:min-h-[30px] @max-[760px]/workspace:[&_td:first-child]:pr-[42px]! @max-[760px]/workspace:[&_td:last-child]:absolute @max-[760px]/workspace:[&_td:last-child]:top-3 @max-[760px]/workspace:[&_td:last-child]:right-(--space-panel)'
const compactTable = [compactHeader, compactCells, compactRows].join(' ')

export const templatesTableClass = [
  compactTable,
  compactRecord,
  '@max-[760px]/workspace:[&_td:nth-child(2)]:col-span-full @max-[760px]/workspace:[&_td:nth-child(2)]:before:content-["Description"] @max-[760px]/workspace:[&_td:nth-child(3)]:before:content-["Last_updated"]',
].join(' ')

export const membersTableClass = [
  compactTable,
  compactRecord,
  '@max-[760px]/workspace:[&_td:nth-child(2)]:col-span-full @max-[760px]/workspace:[&_td:nth-child(2)]:before:content-["Email"] @max-[760px]/workspace:[&_td:nth-child(3)]:before:content-["Role"] @max-[760px]/workspace:[&_td:nth-child(4)]:before:content-["Date_joined"]',
].join(' ')

export const invitationsTableClass = [
  compactTable,
  compactRecord,
  '@max-[760px]/workspace:[&_td:nth-child(2)]:before:content-["Role"] @max-[760px]/workspace:[&_td:nth-child(3)]:before:content-["Status"] @max-[760px]/workspace:[&_td:nth-child(4)]:before:content-["Expires"]',
].join(' ')

export const comparisonTableClass = [
  compactTable,
  'mt-4 rounded-lg border border-border [&_table]:table-fixed [&_th:first-child]:w-[16%] [&_th:last-child]:w-[17%] [&_td]:align-top! [&_td]:leading-[1.65] [&_.button.link]:mt-2',
  '@max-[760px]/workspace:[&_tr]:grid-cols-1! @max-[760px]/workspace:[&_td]:col-span-full @max-[760px]/workspace:[&_td:nth-child(2)]:before:content-["Reference_template"] @max-[760px]/workspace:[&_td:nth-child(3)]:before:content-["Current_contract"] @max-[760px]/workspace:[&_td:nth-child(4)]:before:content-["Result"] @max-[760px]/workspace:[&_td:nth-child(4)]:before:text-[11px] @max-[760px]/workspace:[&_td:nth-child(4)]:before:font-semibold @max-[760px]/workspace:[&_td:nth-child(4)]:before:text-muted-foreground',
].join(' ')

const contractsTableBase = [
  '[&_table]:table-fixed [&_:is(th,td)]:px-2.5! [&_:is(th,td):first-child]:pl-(--space-panel)! [&_:is(th,td):last-child]:px-1.5! [&_:is(th,td):last-child]:text-right',
  '@max-[1080px]/workspace:overflow-visible @max-[1080px]/workspace:[&_table]:block @max-[1080px]/workspace:[&_thead]:sr-only @max-[1080px]/workspace:[&_tbody]:grid @max-[1080px]/workspace:[&_tbody]:grid-cols-2 @max-[760px]/workspace:[&_tbody]:grid-cols-1 @max-[1080px]/workspace:[&_tbody]:gap-3 @max-[1080px]/workspace:[&_tbody]:px-(--space-panel) @max-[1080px]/workspace:[&_tbody]:pb-(--space-panel)',
  '@max-[1080px]/workspace:[&_tbody_tr]:relative @max-[1080px]/workspace:[&_tbody_tr]:grid @max-[1080px]/workspace:[&_tbody_tr]:grid-cols-2 @max-[1080px]/workspace:[&_tbody_tr]:content-start @max-[1080px]/workspace:[&_tbody_tr]:gap-x-4 @max-[1080px]/workspace:[&_tbody_tr]:gap-y-3 @max-[1080px]/workspace:[&_tbody_tr]:rounded-lg @max-[1080px]/workspace:[&_tbody_tr]:border @max-[1080px]/workspace:[&_tbody_tr]:border-border @max-[1080px]/workspace:[&_tbody_tr]:p-4 max-[520px]:@max-[1080px]/workspace:[&_tbody_tr]:gap-3 max-[520px]:@max-[1080px]/workspace:[&_tbody_tr]:p-3.5',
  '@max-[1080px]/workspace:[&_td]:flex @max-[1080px]/workspace:[&_td]:min-w-0 @max-[1080px]/workspace:[&_td]:flex-col @max-[1080px]/workspace:[&_td]:items-start @max-[1080px]/workspace:[&_td]:gap-1 @max-[1080px]/workspace:[&_td]:border-0! @max-[1080px]/workspace:[&_td]:px-0! @max-[1080px]/workspace:[&_td]:py-0! @max-[1080px]/workspace:[&_td]:whitespace-normal! @max-[1080px]/workspace:[&_td:first-child]:col-span-full @max-[1080px]/workspace:[&_td:first-child]:min-h-10 @max-[1080px]/workspace:[&_td:first-child]:pl-0! @max-[1080px]/workspace:[&_td:first-child]:pr-[42px]! @max-[1080px]/workspace:[&_td:last-child]:absolute @max-[1080px]/workspace:[&_td:last-child]:top-3 @max-[1080px]/workspace:[&_td:last-child]:right-3 @max-[1080px]/workspace:[&_td:last-child]:px-0!',
  '@max-[1080px]/workspace:[&_td:not(:first-child,:last-child)]:before:text-[11px] @max-[1080px]/workspace:[&_td:not(:first-child,:last-child)]:before:font-semibold @max-[1080px]/workspace:[&_td:not(:first-child,:last-child)]:before:text-muted-foreground @max-[1080px]/workspace:[&_td:nth-child(2)]:before:content-["Counterparty"] @max-[1080px]/workspace:[&_td:nth-child(3)]:before:content-["Status"] @max-[1080px]/workspace:[&_td:nth-child(4)]:before:content-["Expiry_date"] @max-[1080px]/workspace:[&_td:nth-child(5)]:before:content-["Tags"]',
].join(' ')

export const contractsTableClass = [
  contractsTableBase,
  '[&_th:nth-child(1)]:w-[23%] [&_th:nth-child(2)]:w-[16%] [&_th:nth-child(3)]:w-[10%] [&_th:nth-child(4)]:w-[12%] [&_th:nth-child(5)]:w-[12%] [&_th:nth-child(6)]:w-[12%] [&_th:nth-child(7)]:w-[10%] [&_th:nth-child(8)]:w-[58px] [&_th:nth-child(8)]:text-[9px]!',
  '[&_td:is(:nth-child(4),:nth-child(7))]:text-xs [&_td:is(:nth-child(4),:nth-child(7))]:whitespace-normal [&_td:is(:nth-child(4),:nth-child(7))]:tabular-nums',
  '@max-[1080px]/workspace:[&_td:nth-child(6)]:before:content-["Processing"] @max-[1080px]/workspace:[&_td:nth-child(7)]:before:content-["Updated"]',
].join(' ')

// Account contracts have no processing column.
export const accountContractsTableClass = [
  contractsTableBase,
  '[&_th:nth-child(1)]:w-[27%] [&_th:nth-child(2)]:w-[19%] [&_th:nth-child(3)]:w-[12%] [&_th:nth-child(4)]:w-[13%] [&_th:nth-child(5)]:w-[17%] [&_th:nth-child(6)]:w-[12%] [&_th:nth-child(7)]:w-[58px] [&_th:nth-child(7)]:text-[9px]!',
  '[&_td:is(:nth-child(4),:nth-child(6))]:text-xs [&_td:is(:nth-child(4),:nth-child(6))]:whitespace-normal [&_td:is(:nth-child(4),:nth-child(6))]:tabular-nums',
  '@max-[1080px]/workspace:[&_td:nth-child(6)]:before:content-["Updated"]',
].join(' ')
