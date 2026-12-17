const SECOND_PAGE_HEADING = /^[ \t]*4\.[ \t]+TERMINATION[ \t]*(?=[:\r\n]|$)/im

export function documentPages(text: string): string[] {
  const pageBreak = text.search(SECOND_PAGE_HEADING)
  return pageBreak > 0
    ? [text.slice(0, pageBreak), text.slice(pageBreak)]
    : [text]
}
