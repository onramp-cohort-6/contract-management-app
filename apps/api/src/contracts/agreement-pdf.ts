import { maxAgreementLength } from '@pactly/contracts'
import { ExtractionError, extractPdfText } from '../documents/pdf-text.js'
import { HttpError } from '../http-error.js'

// The text must fit in an agreement, and a member is waiting for the answer.
const limits = {
  maxPages: 200,
  maxCharacters: maxAgreementLength,
  timeoutMs: 30_000,
}

const tooLargeMessage =
  'This PDF is too long for an agreement. Use one with up to 200 pages and 60,000 characters of text.'

// Each parser can use a lot of memory, so a busy API refuses instead of queueing.
let active = 0

export async function readAgreementPdf(data: Uint8Array) {
  if (active >= 2)
    throw new HttpError(503, 'PDF reading is busy. Try again in a moment.')
  active++
  try {
    const pages = await extractPdfText(data, limits)
    // The agreement joins the pages with line breaks, which count too.
    if (pages.join('\n').length > maxAgreementLength)
      throw new ExtractionError('too_large')
    return pages.map((text, index) => ({ pageNumber: index + 1, text }))
  } catch (error) {
    if (error instanceof ExtractionError)
      throw new HttpError(
        422,
        error.failure === 'too_large' ? tooLargeMessage : error.message,
      )
    throw error
  } finally {
    active--
  }
}
