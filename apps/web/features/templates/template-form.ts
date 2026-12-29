import { z } from 'zod'
import {
  createTemplateRequestSchema,
  pdfFilenameSchema,
} from '@pactly/contracts'
import { validatePdf } from '@/lib/demo-documents'

const [pdfRequest, textRequest] = createTemplateRequestSchema.options
const missingDetails = 'Choose a PDF or enter reference text.'

export function templateFileError(file: File, account: boolean) {
  const issue = validatePdf(file)
  if (issue) return issue
  if (account && !pdfFilenameSchema.safeParse(file.name).success)
    return 'Choose a PDF with a filename up to 255 characters.'
  return ''
}

export function templateFormSchema(account: boolean, hasPdf: boolean) {
  return z
    .object({
      name: account
        ? pdfRequest.shape.name
        : z.string().trim().min(1, 'Enter a template name.'),
      description: account ? pdfRequest.shape.description.unwrap() : z.string(),
      text: z.string().trim(),
      file: z.file().optional(),
    })
    .superRefine((values, ctx) => {
      if (!values.text && !values.file && !hasPdf) {
        ctx.addIssue({
          code: 'custom',
          path: ['text'],
          message: missingDetails,
        })
      }
      // A selected account PDF takes precedence. Keep the text for removal.
      if (account && !values.file && values.text) {
        const result = textRequest.shape.contentText.safeParse(values.text)
        if (!result.success) {
          ctx.addIssue({
            code: 'custom',
            path: ['text'],
            message: result.error.issues[0].message,
          })
        }
      }
    })
}
