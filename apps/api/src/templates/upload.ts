import type { RequestHandler } from 'express'
import multer, { MulterError } from 'multer'
import { pdfFilenameSchema } from '@pactly/contracts'
import { HttpError } from '../http-error.js'

const upload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: 'utf8',
  limits: { fileSize: 20 * 1024 * 1024, files: 1, fields: 4 },
}).single('file')

// Parses multipart requests and leaves JSON bodies untouched.
export const readPdfUpload: RequestHandler = (req, res, next) => {
  upload(req, res, (error?: unknown) => {
    if (error instanceof MulterError && error.code === 'LIMIT_FILE_SIZE') {
      next(new HttpError(413, 'PDF files can be up to 20 MB'))
    } else if (error) {
      next(new HttpError(400, 'Invalid template upload'))
    } else if (
      req.file &&
      (req.file.buffer.toString('latin1', 0, 5) !== '%PDF-' ||
        !pdfFilenameSchema.safeParse(req.file.originalname).success)
    ) {
      next(new HttpError(400, 'Upload a valid PDF file'))
    } else {
      next()
    }
  })
}
