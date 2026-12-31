import createQpdf from '@neslinesli93/qpdf-wasm'

// Avoid the intermediate Blob and ArrayBuffer copies for full-size uploads.
const chunks: Buffer[] = []
for await (const chunk of process.stdin) chunks.push(chunk)
const data = Buffer.concat(chunks)
chunks.length = 0
const qpdf = await createQpdf({
  locateFile: () =>
    import.meta.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'),
})
// The module's declarations omit the virtual filesystem's writeFile method.
const fs = qpdf.FS as typeof qpdf.FS & {
  writeFile(path: string, bytes: Uint8Array): void
}
fs.writeFile('/upload.pdf', data)
// QPDF returns zero only for a clean check. Reject warnings and repaired files.
process.exitCode = qpdf.callMain([
  '--check',
  '--suppress-recovery',
  '/upload.pdf',
])
