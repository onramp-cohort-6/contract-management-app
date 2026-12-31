import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { limitWindowsProcess } from './pdf-windows.js'

const MiB = 1024 * 1024

// Never pass document bytes in arguments, logs or inherited environment variables.
// The operating system must enforce the limit before the parser receives input.
export function runPdfParser(
  parser: 'pdf-check' | 'pdf-text-worker',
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
      stdio: ['pipe', 'pipe', 'ignore'],
      env: {
        SystemRoot: process.env.SystemRoot,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
      },
    },
  )
  return new Promise((resolve, reject) => {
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
