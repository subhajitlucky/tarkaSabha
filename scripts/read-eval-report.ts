import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { EVAL_REPORT_MAX_BYTES, parseEvalReport, type EvalReportResult } from '../src/lib/eval-report'

export async function readEvalReport(filename: string): Promise<EvalReportResult> {
  const file = await open(filename, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile()) throw new Error('not a regular file')
    if (stat.size > EVAL_REPORT_MAX_BYTES) {
      return { ok: false as const, issues: [{ path: '$', message: 'Report exceeds 1 MiB.' }] }
    }
    const buffer = Buffer.alloc(EVAL_REPORT_MAX_BYTES + 1)
    let size = 0
    while (size < buffer.length) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size, size)
      if (bytesRead === 0) break
      size += bytesRead
    }
    if (size > EVAL_REPORT_MAX_BYTES) {
      return { ok: false as const, issues: [{ path: '$', message: 'Report exceeds 1 MiB.' }] }
    }
    let json: string
    try {
      json = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size))
    } catch {
      return { ok: false as const, issues: [{ path: '$', message: 'Expected UTF-8 text.' }] }
    }
    return parseEvalReport(json)
  } finally {
    await file.close()
  }
}
