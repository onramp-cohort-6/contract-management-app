import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Response } from 'express'

export type Download = {
  filename: string
  contentType: string
  contentLength?: number
  body: Readable
}

export async function sendFile(res: Response, file: Download) {
  // Set the type last because attachment() infers one from the filename.
  res.attachment(file.filename)
  res.set('Content-Type', file.contentType)
  if (file.contentLength !== undefined)
    res.set('Content-Length', String(file.contentLength))
  try {
    await pipeline(file.body, res)
  } catch (error) {
    // The client cancelled. The pipeline has already closed both streams.
    if (
      !(error instanceof Error) ||
      !('code' in error) ||
      error.code !== 'ERR_STREAM_PREMATURE_CLOSE'
    )
      throw error
  }
}
