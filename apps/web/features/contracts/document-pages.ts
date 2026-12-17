const SECOND_PAGE_HEADING = '4. TERMINATION'

export function documentPages(text: string): string[] {
  const pageBreak = text.indexOf(SECOND_PAGE_HEADING)
  return pageBreak > 0
    ? [text.slice(0, pageBreak), text.slice(pageBreak)]
    : [text]
}
