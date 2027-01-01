type SourceSegment = Readonly<{
  id: string
  startOffset: number
  endOffset: number
  text: string
}>

type AgreementSource = Readonly<{
  documentVersionId: string
  text: string
  segments: readonly SourceSegment[]
}>

function segmentEnd(text: string, start: number, maxBytes: number) {
  let bytes = 0
  let end = start
  let paragraph = start
  let line = start
  let word = start
  for (const character of text.slice(start)) {
    bytes += Buffer.byteLength(character)
    if (bytes > maxBytes) break
    end += character.length
    if (character === '\n') {
      line = end
      if (text[end - 2] === '\n') paragraph = end
    }
    if (/\s/u.test(character)) word = end
  }
  if (end === text.length) return end
  if (paragraph > start) return paragraph
  if (line > start) return line
  return word > start ? word : end
}

// Slice the exact stored agreement text. All offsets are half-open UTF-16
// ranges so they also work with String.slice and with Pactly's text limits.
export function prepareAgreementSource(
  documentVersionId: string,
  text: string,
  maxSegmentBytes = 2_048,
): AgreementSource {
  if (!Number.isSafeInteger(maxSegmentBytes) || maxSegmentBytes < 4) {
    throw new RangeError('Source segments must allow at least four bytes')
  }
  const segments: SourceSegment[] = []
  let start = 0
  while (start < text.length) {
    const end = segmentEnd(text, start, maxSegmentBytes)
    segments.push({
      id: `s-${segments.length + 1}`,
      text: text.slice(start, end),
      startOffset: start,
      endOffset: end,
    })
    start = end
  }
  return { documentVersionId, text, segments }
}

// Confirms the location of an exact quotation. The caller must separately
// establish whether the evidence supports a claim and its qualifications.
export function verifyQuotation(
  source: AgreementSource,
  { segmentId, quote }: { segmentId: string; quote: string },
) {
  if (!quote.trim() || /[\uD800-\uDFFF]/u.test(quote)) return undefined
  const segment = source.segments[Number(segmentId.slice(2)) - 1]
  if (!segment || segment.id !== segmentId) return undefined
  const localOffset = segment.text.indexOf(quote)
  if (localOffset < 0 || segment.text.indexOf(quote, localOffset + 1) !== -1) {
    return undefined
  }
  const startOffset = segment.startOffset + localOffset
  const endOffset = startOffset + quote.length
  if (source.text.slice(startOffset, endOffset) !== quote) return undefined
  return {
    documentVersionId: source.documentVersionId,
    segmentId,
    quote,
    startOffset,
    endOffset,
  }
}
