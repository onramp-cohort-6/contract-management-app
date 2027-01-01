import { runPdfParser } from './pdf-process.js'

// These messages are saved with the document and shown to members, so they
// must not include parser output or storage details.
const failureMessages = {
  no_text:
    'No text was found in this PDF. It may be a scan, which is not supported yet.',
  password: 'This PDF is password protected. Upload an unprotected copy.',
  unreadable: 'The text in this PDF could not be read. Upload another copy.',
  too_large: 'This PDF has too many pages or too much text to process.',
  timeout: 'Reading this PDF took too long.',
  missing_file: 'The stored PDF could not be found. Upload it again.',
} as const
export type ExtractionFailure = keyof typeof failureMessages

// The document itself is the problem, so another attempt would fail again.
export class ExtractionError extends Error {
  constructor(readonly failure: ExtractionFailure) {
    super(failureMessages[failure])
  }
}

export type PdfTextResult = { pages: string[] } | { failure: ExtractionFailure }

const limits = {
  maxPages: 1000,
  maxCharacters: 2_000_000,
  timeoutMs: 60_000,
}

// Returns one entry per page, in order. A page without text is an empty string.
export async function extractPdfText(
  data: Uint8Array,
  { timeoutMs, ...input } = limits,
  run = runPdfParser,
): Promise<string[]> {
  let result: PdfTextResult
  try {
    const output = await run('pdf-text-worker', data, timeoutMs, input)
    result = JSON.parse(output.toString('utf8'))
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'timeout' || error.message === 'too_large')
    )
      throw new ExtractionError(error.message)
    // A launch or pipe failure says nothing about the document. Let BullMQ retry.
    throw error
  }
  if ('failure' in result) throw new ExtractionError(result.failure)
  return result.pages
}
