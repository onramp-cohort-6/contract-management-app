import type { RequestHandler } from 'express'
import { Worker } from 'node:worker_threads'
import multer, { MulterError } from 'multer'
import { pdfFilenameSchema } from '@pactly/contracts'
import { HttpError } from '../http-error.js'

const upload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: 'utf8',
  limits: { fileSize: 20 * 1024 * 1024, files: 1, fields: 4 },
}).single('file')

function hasPdfMarkers({
  buffer,
  mimetype,
  originalname,
}: Express.Multer.File) {
  return (
    // Browsers send octet-stream when the system has no PDF association.
    ['application/pdf', 'application/octet-stream'].includes(mimetype) &&
    pdfFilenameSchema.safeParse(originalname).success &&
    /^%PDF-[12]\.\d/.test(buffer.toString('latin1', 0, 8)) &&
    // Readers look for the trailer in the last 1024 bytes.
    /startxref\s+\d+\s+%%EOF/.test(buffer.subarray(-1024).toString('latin1'))
  )
}

// Run the synchronous parser outside the API event loop. Limit concurrent
// checks and terminate stalled workers, including during stream decoding.
let activeUploads = 0
async function checkPdf(buffer: Buffer) {
  const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
  const worker = new Worker(
    new URL(`./pdf-check.${extension}`, import.meta.url),
    {
      workerData: buffer,
      stdout: true,
      stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 128 },
    },
  )
  // Discard diagnostics that may include document data.
  worker.stdout.resume()
  worker.stderr.resume()
  let failed = false
  const timeout = setTimeout(() => {
    failed = true
    void worker.terminate()
  }, 10_000)
  try {
    return await new Promise<boolean>((resolve) => {
      worker.once('error', () => {
        failed = true
      })
      worker.once('exit', (code) => resolve(!failed && code === 0))
    })
  } finally {
    clearTimeout(timeout)
  }
}

async function validatePdf(file: Express.Multer.File) {
  if (!hasPdfMarkers(file) || !(await checkPdf(file.buffer))) {
    throw new HttpError(400, 'Upload a valid PDF file')
  }
}

// Parses multipart requests and leaves JSON bodies untouched.
export const readPdfUpload: RequestHandler = (req, res, next) => {
  if (!req.is('multipart/form-data')) return next()
  // Reserve capacity before Multer buffers the file. Excess requests skip
  // the upload entirely, so there is no queue of PDFs waiting for workers.
  if (activeUploads >= 2)
    return next(
      new HttpError(503, 'PDF uploads are busy. Try again in a moment.'),
    )
  activeUploads++
  // A total body deadline also covers clients that keep sending small chunks.
  // Destroying the request lets Multer clean up before releasing the slot.
  const deadline = setTimeout(() => req.destroy(), 60_000)
  function finish(error?: unknown) {
    activeUploads--
    next(error)
  }
  upload(req, res, (error?: unknown) => {
    clearTimeout(deadline)
    if (error instanceof MulterError && error.code === 'LIMIT_FILE_SIZE') {
      finish(new HttpError(413, 'PDF files can be up to 20 MB'))
    } else if (error) {
      finish(new HttpError(400, 'Invalid PDF upload'))
    } else if (req.file) {
      void validatePdf(req.file).then(() => finish(), finish)
    } else {
      finish()
    }
  })
}
