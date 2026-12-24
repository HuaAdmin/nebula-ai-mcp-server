import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'

export interface NebulaClientConfig {
  baseUrl: string
  apiKey: string
  timeoutMs?: number
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.pdf': 'application/pdf',
}

export class NebulaClient {
  private readonly baseUrl: string
  private readonly apiKey: string
  private readonly defaultTimeoutMs: number

  constructor(cfg: NebulaClientConfig) {
    this.baseUrl = cfg.baseUrl.replace(/\/+$/, '')
    this.apiKey = cfg.apiKey.trim()
    this.defaultTimeoutMs = cfg.timeoutMs ?? 210_000
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    const h: Record<string, string> = {
      Accept: 'application/json',
      ...extra,
    }
    if (this.apiKey) {
      h.Authorization = `Bearer ${this.apiKey}`
    }
    return h
  }

  async request<T = any>(
    method: string,
    path: string,
    options?: {
      query?: Record<string, string | number | boolean | undefined>
      body?: unknown
      timeoutMs?: number
      headers?: Record<string, string>
    }
  ): Promise<T> {
    const url = new URL(this.baseUrl + path)
    if (options?.query) {
      for (const [k, v] of Object.entries(options.query)) {
        if (v !== undefined && v !== '') {
          url.searchParams.set(k, String(v))
        }
      }
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? this.defaultTimeoutMs)
    try {
      const hasBody = options?.body !== undefined
      const resp = await fetch(url, {
        method,
        headers: this.headers(
          hasBody
            ? { 'Content-Type': 'application/json', ...(options?.headers ?? {}) }
            : options?.headers
        ),
        body: hasBody ? JSON.stringify(options?.body) : undefined,
        signal: controller.signal,
      })

      const text = await resp.text()
      let data: any = {}
      if (text) {
        try {
          data = JSON.parse(text)
        } catch {
          data = { raw: text }
        }
      }
      if (!resp.ok) {
        const msg =
          data?.error?.message ||
          (typeof data?.error === 'string' ? data.error : '') ||
          data?.message ||
          `HTTP ${resp.status}`
        throw new Error(`Nebula API error (${resp.status}): ${msg}`)
      }
      return data as T
    } finally {
      clearTimeout(timer)
    }
  }

  async uploadLocalFile(
    filePath: string,
    assetType: 'image' | 'mask' | 'video' | 'audio' | 'pdf' = 'image',
    durationSec?: number
  ) {
    const absPath = resolve(filePath)
    const buf = await readFile(absPath)
    const filename = basename(absPath)
    const ext = extname(filename).toLowerCase()
    const mimeType = MIME_BY_EXT[ext] ?? 'application/octet-stream'

    const form = new FormData()
    form.append('file', new Blob([buf], { type: mimeType }), filename)
    form.append('asset_type', assetType)
    if (durationSec && durationSec > 0) {
      form.append('duration_sec', String(durationSec))
    }

    const resp = await fetch(this.baseUrl + '/api/open/v1/assets/upload', {
      method: 'POST',
      headers: this.headers(),
      body: form,
    })
    const data: any = await resp.json().catch(() => ({}))
    if (!resp.ok) {
      const msg = data?.error?.message || data?.error || `HTTP ${resp.status}`
      throw new Error(`Upload failed (${resp.status}): ${msg}`)
    }
    return data
  }

  async downloadTaskOutputs(taskNo: string, outputDir: string) {
    const detail = await this.request<{ task: any }>('GET', `/api/open/v1/tasks/${encodeURIComponent(taskNo)}`)
    const task = detail.task
    if (!task) {
      throw new Error(`Task ${taskNo} not found`)
    }
    const outputs: any[] = Array.isArray(task.outputs) ? task.outputs : []
    if (outputs.length === 0) {
      throw new Error(`Task ${taskNo} has no downloadable outputs (status=${task.status})`)
    }

    const absDir = resolve(outputDir)
    await mkdir(absDir, { recursive: true })

    const saved: Array<{ path: string; url: string; mime_type: string; bytes: number }> = []
    for (let i = 0; i < outputs.length; i++) {
      const out = outputs[i]
      const rawUrl: string = out.public_url
      const fullUrl = rawUrl.startsWith('http://') || rawUrl.startsWith('https://') ? rawUrl : this.baseUrl + rawUrl
      const res = await fetch(fullUrl)
      if (!res.ok) {
        throw new Error(`Failed to download output #${i + 1}: HTTP ${res.status}`)
      }
      const arr = Buffer.from(await res.arrayBuffer())
      const ext = extFromMime(out.mime_type || res.headers.get('content-type') || '')
      const fileName = `${taskNo}_L${(out.layer_index ?? i) + 1}.${ext}`
      const destPath = join(absDir, fileName)
      await writeFile(destPath, arr)
      saved.push({
        path: destPath,
        url: fullUrl,
        mime_type: out.mime_type || res.headers.get('content-type') || 'application/octet-stream',
        bytes: arr.byteLength,
      })
    }
    return { task_no: taskNo, status: task.status, saved_files: saved }
  }
}

function extFromMime(mime: string): string {
  const m = mime.split(';')[0].trim().toLowerCase()
  switch (m) {
    case 'image/png':
      return 'png'
    case 'image/jpeg':
      return 'jpg'
    case 'image/webp':
      return 'webp'
    case 'image/gif':
      return 'gif'
    case 'image/svg+xml':
      return 'svg'
    case 'video/mp4':
      return 'mp4'
    case 'video/webm':
      return 'webm'
    default:
      return 'bin'
  }
}
