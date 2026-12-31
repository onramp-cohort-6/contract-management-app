import { deflateSync } from 'node:zlib'

// A single blank page with a comment in its content stream. Calculate offsets
// after choosing the line endings so the CRLF fixture has a valid index too.
export function pdf(label: string, newline = '\n', streamIndex = false) {
  let document = '%PDF-1.7' + newline
  const offsets: number[] = []
  const content = '%' + label + newline
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 4 0 R >>',
    `<< /Length ${String(content.length).padStart(8, '0')} >>${newline}stream${newline}${content}endstream`,
  ]
  for (const [index, object] of objects.entries()) {
    offsets.push(document.length)
    document += [`${index + 1} 0 obj`, object, 'endobj', ''].join(newline)
  }
  const start = document.length
  const trailer =
    'startxref' +
    newline +
    String(start).padStart(8, '0') +
    newline +
    '%%EOF' +
    newline
  if (streamIndex) {
    // /W [1 4 2] encodes the entry type, byte offset and generation.
    const entries = [...offsets, start].map(
      (offset) => '01' + offset.toString(16).padStart(8, '0') + '0000',
    )
    const data = '0000000000ffff' + entries.join('') + '>'
    return (
      document +
      [
        '5 0 obj',
        `<< /Type /XRef /Size 6 /Root 1 0 R /W [1 4 2] /Filter /ASCIIHexDecode /Length ${data.length} >>`,
        'stream',
        data,
        'endstream',
        'endobj',
        trailer,
      ].join(newline)
    )
  }
  // Each classic xref entry occupies 20 bytes, including the line ending.
  const padding = newline === '\n' ? ' ' : ''
  return (
    document +
    [
      'xref',
      '0 5',
      '0000000000 65535 f' + padding,
      ...offsets.map(
        (offset) => `${String(offset).padStart(10, '0')} 00000 n${padding}`,
      ),
      'trailer',
      '<< /Size 5 /Root 1 0 R >>',
      trailer,
    ].join(newline)
  )
}

export const malformedPdf = '%PDF-1.7\nbody\nstartxref\n0\n%%EOF\n'

// One page per entry. An empty entry is a page without text, like a scan.
export function textPdf(pages: string[], compress = false, streamPadding = 0) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${4 + index * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (const [index, text] of pages.entries()) {
    const lines = text
      .split('\n')
      .map((line) => `(${line.replace(/[\\()]/g, '\\$&')}) Tj T*`)
    const content = text
      ? `BT /F1 12 Tf 14 TL 72 720 Td ${lines.join(' ')} ET`
      : '%'
    // Pad the content stream outside the text operators so the decoder
    // expands the bytes without laying out millions of space glyphs.
    const padded = ' '.repeat(streamPadding) + content
    const stream = compress ? deflateSync(padded).toString('hex') + '>' : padded
    const filter = compress ? '/Filter [/ASCIIHexDecode /FlateDecode]' : ''
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + index * 2} 0 R >>`,
      `<< /Length ${stream.length} ${filter} >>\nstream\n${stream}\nendstream`,
    )
  }
  let document = '%PDF-1.7\n'
  const offsets = objects.map((object, index) => {
    const offset = document.length
    document += `${index + 1} 0 obj\n${object}\nendobj\n`
    return offset
  })
  const start = document.length
  return (
    document +
    [
      'xref',
      `0 ${objects.length + 1}`,
      '0000000000 65535 f ',
      ...offsets.map(
        (offset) => `${String(offset).padStart(10, '0')} 00000 n `,
      ),
      'trailer',
      `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
      'startxref',
      start,
      '%%EOF\n',
    ].join('\n')
  )
}
