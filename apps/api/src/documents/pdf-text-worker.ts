import { fileURLToPath } from 'node:url'
import { buffer } from 'node:stream/consumers'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PdfTextResult } from './pdf-text.js'

const data = new Uint8Array(await buffer(process.stdin))
const [maxPages, maxCharacters] = process.argv.slice(2).map(Number)
const assets = new URL('./', import.meta.resolve('pdfjs-dist/package.json'))
// PDF.js requires a trailing slash, also on Windows.
const assetPath = (name: string) =>
  fileURLToPath(new URL(name, assets)).replaceAll('\\', '/')

// PostgreSQL rejects NUL and unpaired surrogates. Other control characters
// carry no meaning in extracted text.
function cleanText(text: string) {
  return text
    .replace(/\p{Cs}|[^\P{Cc}\t\n]/gu, '')
    .replace(/[^\S\n]+$/gm, '')
    .trim()
}

async function readPages(): Promise<PdfTextResult> {
  const task = getDocument({
    data,
    verbosity: 0,
    // Read fonts and character maps from the package, never from the network.
    cMapUrl: assetPath('cmaps/'),
    standardFontDataUrl: assetPath('standard_fonts/'),
    useSystemFonts: false,
  })
  try {
    const document = await task.promise
    if (document.numPages > maxPages) return { failure: 'too_large' }
    const pages: string[] = []
    let characters = 0
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number)
      const { items } = await page.getTextContent()
      const text = cleanText(
        items
          .map((item) =>
            'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '',
          )
          .join(''),
      )
      page.cleanup()
      characters += text.length
      if (characters > maxCharacters) return { failure: 'too_large' }
      pages.push(text)
    }
    // Scanned documents hold images only. They need OCR.
    return characters ? { pages } : { failure: 'no_text' }
  } catch (error) {
    const password =
      error instanceof Error && error.name === 'PasswordException'
    return { failure: password ? 'password' : 'unreadable' }
  } finally {
    await task.destroy()
  }
}

process.stdout.write(JSON.stringify(await readPages()))
