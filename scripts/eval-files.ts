import { constants } from 'node:fs'
import { open, writeFile } from 'node:fs/promises'

export async function readLocalJson(path: string, maxBytes: number): Promise<unknown> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK).catch(() => { throw new Error('Cannot open input file') })
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > maxBytes) throw new Error('Input must be a regular file within the size limit')
    const buf = Buffer.alloc(maxBytes + 1)
    let length = 0
    while (length < buf.length) {
      const { bytesRead } = await file.read(buf, length, buf.length - length, length)
      if (!bytesRead) break
      length += bytesRead
    }
    if (length > maxBytes) throw new Error('JSON input exceeds size limit')
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(0, length)))
    } catch {
      throw new Error('Expected UTF-8 JSON')
    }
  } finally {
    await file.close()
  }
}

export async function writeNewJson(path: string, value: unknown, maxBytes?: number) {
  const text = JSON.stringify(value, null, 2) + '\n'
  if (maxBytes !== undefined && Buffer.byteLength(text) > maxBytes) throw new Error('Generated file exceeds size limit')
  await writeFile(path, text, { flag: 'wx', mode: 0o600 }).catch(() => { throw new Error('Cannot create output file; choose a new path') })
}
