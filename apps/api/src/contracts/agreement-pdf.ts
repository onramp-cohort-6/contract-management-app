import { maxAgreementLength } from '@pactly/contracts'
import { ExtractionError, extractPdfText } from '../documents/pdf-text.js'
import { HttpError } from '../http-error.js'

// The text must fit in an agreement, and a member is waiting for the answer.
const limits = {
  maxPages: 200,
  maxCharacters: maxAgreementLength,
  timeoutMs: 30_000,
}

// Each parser can use a lot of memory, so a busy API refuses instead of queueing.
let active = 0

export async function readAgreementPdf(data: Uint8Array) {
  if (active >= 2)
    throw new HttpError(503, 'PDF reading is busy. Try again in a moment.')
  active++
  try {
    const pages = await extractPdfText(data, limits)
    return pages.map((text, index) => ({ pageNumber: index + 1, text }))
  } catch (error) {
    if (error instanceof ExtractionError)
      throw new HttpError(422, error.message)
    throw error
  } finally {
    active--
  }
}
