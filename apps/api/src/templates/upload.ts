import type { RequestHandler } from 'express'
import multer, { MulterError } from 'multer'
import { pdfFilenameSchema } from '@pactly/contracts'
import { HttpError } from '../http-error.js'

const upload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: 'utf8',
  limits: { fileSize: 20 * 1024 * 1024, files: 1, fields: 4 },
}).single('file')

// Checks the declared type, filename, header and end-of-file trailer. This
// rejects renamed and truncated files but does not parse the document.
function isPdf({ buffer, mimetype, originalname }: Express.Multer.File) {
  return (
    // Browsers send octet-stream when the system has no PDF association.
    ['application/pdf', 'application/octet-stream'].includes(mimetype) &&
    pdfFilenameSchema.safeParse(originalname).success &&
    /^%PDF-[12]\.\d/.test(buffer.toString('latin1', 0, 8)) &&
    // Readers look for the trailer in the last 1024 bytes.
    /startxref\s+\d+\s+%%EOF/.test(buffer.subarray(-1024).toString('latin1'))
  )
}

// Parses multipart requests and leaves JSON bodies untouched.
export const readPdfUpload: RequestHandler = (req, res, next) => {
  upload(req, res, (error?: unknown) => {
    if (error instanceof MulterError && error.code === 'LIMIT_FILE_SIZE') {
      next(new HttpError(413, 'PDF files can be up to 20 MB'))
    } else if (error) {
      next(new HttpError(400, 'Invalid template upload'))
    } else if (req.file && !isPdf(req.file)) {
      next(new HttpError(400, 'Upload a valid PDF file'))
    } else {
      next()
    }
  })
}
