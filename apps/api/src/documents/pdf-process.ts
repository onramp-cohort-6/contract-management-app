import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { limitWindowsProcess } from './pdf-windows.js'

const MiB = 1024 * 1024

type PdfParser = 'pdf-check' | 'pdf-text-worker'

export function pdfParserEnvironment(
  parser: PdfParser,
  platform = process.platform,
) {
  return {
    SystemRoot: process.env.SystemRoot,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    // glibc arenas reserve virtual address space under prlimit, even when idle.
    ...(platform === 'linux' &&
      parser === 'pdf-check' && { MALLOC_ARENA_MAX: '2' }),
  }
}

// QPDF can echo arbitrary document data. Drain its pipe, keep only a small
// prefix, and expose only fixed categories, never the diagnostic text.
export function qpdfDiagnostics() {
  const prefix = Buffer.alloc(4096)
  let length = 0
  let truncated = false
  return {
    append(chunk: Buffer) {
      const copied = chunk.copy(prefix, length)
      length += copied
      if (copied < chunk.length) truncated = true
    },
    summary() {
      const message = prefix.toString('utf8', 0, length)
      let category = 'unclassified'
      if (!length) category = 'empty'
      else if (
        /bad_alloc|out of memory|failed to allocate|cannot allocate memory/i.test(
          message,
        )
      )
        category = 'allocation'
      else if (
        /invalid password|password required|encrypted file/i.test(message)
      )
        category = 'password'
      else if (/startxref|xref (?:table|stream)|cross-reference/i.test(message))
        category = 'cross_reference'
      else if (/Root dictionary|Catalog/i.test(message)) category = 'catalog'
      else if (
        /unexpected (?:end of file|EOF)|premature EOF|truncated/i.test(message)
      )
        category = 'truncated_input'
      else if (
        /stream (?:data|length|encoding)|decode stream|flate/i.test(message)
      )
        category = 'stream'
      return { category, truncated }
    },
  }
}

// Never pass document bytes in arguments, logs or inherited environment variables.
// The operating system must enforce the limit before the parser receives input.
export function runPdfParser(
  parser: PdfParser,
  data: Uint8Array,
  timeoutMs: number,
  options?: { maxPages: number; maxCharacters: number },
): Promise<Buffer> {
  const windows = process.platform === 'win32'
  if (!windows && process.platform !== 'linux')
    throw new Error('Unsupported PDF sandbox platform')
  const heap = options ? 512 : 128
  const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
  const args = [
    '--disable-wasm-trap-handler',
    `--max-old-space-size=${heap}`,
    fileURLToPath(new URL(`./${parser}.${extension}`, import.meta.url)),
    ...(options
      ? [String(options.maxPages), String(options.maxCharacters)]
      : []),
  ]
  // Linux counts virtual reservations too. Node alone reserves about 1.3 GiB.
  const child = spawn(
    windows ? process.execPath : '/usr/bin/prlimit',
    windows
      ? args
      : [
          `--as=${(options ? 3072 : 2560) * MiB}`,
          '--',
          process.execPath,
          ...args,
        ],
    {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: pdfParserEnvironment(parser),
    },
  )
  return new Promise((resolve, reject) => {
    const diagnostics = parser === 'pdf-check' ? qpdfDiagnostics() : undefined
    if (diagnostics)
      child.stderr.on('data', (chunk: Buffer) => diagnostics.append(chunk))
    else child.stderr.resume()
    const controller = new AbortController()
    const output: Buffer[] = []
    let size = 0
    let failure: Error | undefined
    const stop = (error: Error) => {
      failure ??= error
      controller.abort()
      child.kill('SIGKILL')
    }
    // Give Windows a bounded setup phase. The parser still has its original
    // deadline from the moment it receives the document.
    const timeout = () => stop(new Error('timeout'))
    let timer = setTimeout(timeout, Math.min(10_000, timeoutMs))
    const send = () => {
      if (failure) return
      clearTimeout(timer)
      timer = setTimeout(timeout, timeoutMs)
      child.stdin.end(data)
    }
    child.once('error', stop)
    child.stdin.on('error', stop)
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > 16 * MiB) stop(new Error('too_large'))
      else output.push(chunk)
    })
    child.once('close', (code, signal) => {
      clearTimeout(timer)
      controller.abort()
      if (failure || code !== 0) {
        // Never log parser output, exception text or document data.
        const reason =
          failure?.message === 'timeout'
            ? 'timeout'
            : failure?.message === 'too_large'
              ? 'output_limit'
              : failure
                ? 'launch_or_io'
                : 'parser_exit'
        process.stderr.write(
          JSON.stringify({
            event: 'pdf_parser_failed',
            parser,
            reason,
            code,
            signal,
            ...(diagnostics && {
              inputBytes: data.byteLength,
              qpdf: diagnostics.summary(),
            }),
          }) + '\n',
        )
      }
      if (failure) reject(failure)
      else if (code !== 0) reject(new Error('PDF parser failed'))
      else resolve(Buffer.concat(output))
    })
    if (windows && child.pid)
      void limitWindowsProcess(child.pid, (heap + 384) * MiB, controller.signal)
        .then(send)
        .catch(stop)
    else if (!windows) send()
  })
}
