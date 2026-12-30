import { Worker } from 'node:worker_threads'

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

export type PdfTextInput = {
  data: Uint8Array
  maxPages: number
  maxCharacters: number
}
export type PdfTextResult = { pages: string[] } | { failure: ExtractionFailure }

const limits = {
  maxPages: 1000,
  maxCharacters: 2_000_000,
  timeoutMs: 60_000,
}

// Returns one entry per page, in order. A page without text is an empty string.
// Parsing runs in its own thread so a hostile or huge file can be stopped.
export async function extractPdfText(
  data: Uint8Array,
  { timeoutMs, ...input } = limits,
): Promise<string[]> {
  const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
  const worker = new Worker(
    new URL(`./pdf-text-worker.${extension}`, import.meta.url),
    {
      workerData: { data, ...input } satisfies PdfTextInput,
      stdout: true,
      stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 512 },
    },
  )
  // Discard diagnostics that may include document data.
  worker.stdout.resume()
  worker.stderr.resume()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const result = await new Promise<PdfTextResult>((resolve, reject) => {
      timer = setTimeout(() => resolve({ failure: 'timeout' }), timeoutMs)
      worker.once('message', resolve)
      worker.once('error', (error) =>
        'code' in error && error.code === 'ERR_WORKER_OUT_OF_MEMORY'
          ? resolve({ failure: 'too_large' })
          : reject(error),
      )
      worker.once('exit', () => reject(new Error('PDF text worker stopped')))
    })
    if ('failure' in result) throw new ExtractionError(result.failure)
    return result.pages
  } finally {
    clearTimeout(timer)
    await worker.terminate()
  }
}
