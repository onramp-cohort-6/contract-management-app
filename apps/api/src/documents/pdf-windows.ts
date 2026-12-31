import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

// Windows Job Objects limit committed process memory, including native and
// ArrayBuffer allocations. The parser waits for stdin until assignment succeeds.
const windowsJob = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PdfJob {
  [StructLayout(LayoutKind.Sequential)]
  struct Limits {
    public long ProcessTime, JobTime;
    public uint Flags;
    public UIntPtr MinWorkingSet, MaxWorkingSet;
    public uint ActiveProcesses;
    public UIntPtr Affinity;
    public uint Priority, Scheduling;
    public ulong Reads, Writes, Other, ReadBytes, WriteBytes, OtherBytes;
    public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob;
  }
  [DllImport("kernel32.dll")]
  static extern IntPtr CreateJobObject(IntPtr attributes, string name);
  [DllImport("kernel32.dll")]
  static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits limits, int size);
  [DllImport("kernel32.dll")]
  static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")]
  static extern bool CloseHandle(IntPtr handle);
  public static void Limit(IntPtr process, uint bytes) {
    var job = CreateJobObject(IntPtr.Zero, null);
    if (job == IntPtr.Zero) throw new Exception("Cannot create PDF job");
    try {
      var limits = new Limits { Flags = 0x100, ProcessMemory = new UIntPtr(bytes) };
      if (!SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(limits)) ||
          !AssignProcessToJobObject(job, process))
        throw new Exception("Cannot limit PDF process");
    } finally { CloseHandle(job); }
  }
}
'@
[PdfJob]::Limit((Get-Process -Id $env:PACTLY_PDF_PID).Handle, [uint32]$env:PACTLY_PDF_LIMIT)
`

export async function limitWindowsProcess(
  pid: number,
  bytes: number,
  signal: AbortSignal,
) {
  await promisify(execFile)(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-EncodedCommand',
      Buffer.from(windowsJob, 'utf16le').toString('base64'),
    ],
    {
      windowsHide: true,
      signal,
      env: {
        SystemRoot: process.env.SystemRoot,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
        PACTLY_PDF_PID: String(pid),
        PACTLY_PDF_LIMIT: String(bytes),
      },
    },
  )
}
