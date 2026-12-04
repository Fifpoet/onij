import { GetUploadToken } from '@/api/file'
import { FileType } from '@/api/types/enums'
import { normalizeFileCdnUrl } from '@/util/qiniuCdn'

export { normalizeFileCdnUrl }

const DEFAULT_DOMAIN = 'https://cloud.onij.fun'
const DEFAULT_UPLOAD_URL = 'https://up-z0.qiniup.com'

async function getUploadCredentials(): Promise<{ token: string; uploadUrl: string; publicBase: string }> {
  const response = await GetUploadToken()
  const token = response.upload_token
  if (!token) {
    throw new Error(response.message || '获取上传凭证失败')
  }
  const publicBase = (response.domain || DEFAULT_DOMAIN).replace(/\/$/, '')
  return {
    token,
    // 后端只签 token / domain，上传入口固定用七牛默认域名
    uploadUrl: DEFAULT_UPLOAD_URL,
    publicBase,
  }
}

function generateUniqueFileName(originalName: string): string {
  const timestamp = Date.now()
  const randomStr = Math.random().toString(36).substring(2, 10)
  const extension = originalName.includes('.') ? originalName.split('.').pop() : ''
  const nameWithoutExt = originalName.includes('.')
    ? originalName.substring(0, originalName.lastIndexOf('.'))
    : originalName
  return `${nameWithoutExt}_${timestamp}_${randomStr}${extension ? '.' + extension : ''}`
}

function localFileFingerprint(file: File): string {
  return `local-${file.size}-${file.lastModified}-${file.name}`
}

export interface QiniuUploadDetail {
  loaded: number
  total: number
  speedBps: number
  resumedBlocks?: number
  totalBlocks?: number
}

export type QiniuUploadProgress = (percent: number, detail?: QiniuUploadDetail) => void

export interface QiniuUploadOptions {
  signal?: AbortSignal
}

/** 直传七牛（FormData），不经过 qiniu-js，避免 HTTP 下 crypto.subtle.digest 报错 */
function uploadViaFormData(
  file: File,
  token: string,
  key: string,
  uploadUrl: string,
  onProgress?: QiniuUploadProgress,
  signal?: AbortSignal,
): Promise<{ key: string; hash: string }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('上传已取消', 'AbortError'))
      return
    }
    const xhr = new XMLHttpRequest()
    const form = new FormData()
    form.append('file', file)
    form.append('token', token)
    form.append('key', key)

    const startedAt = performance.now()
    const onAbort = () => xhr.abort()
    signal?.addEventListener('abort', onAbort, { once: true })

    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort)
    }

    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return
      const elapsedSec = Math.max(0.05, (performance.now() - startedAt) / 1000)
      const pct = Math.min(100, Math.max(0, Math.round((e.loaded / e.total) * 100)))
      onProgress?.(pct, {
        loaded: e.loaded,
        total: e.total,
        speedBps: e.loaded / elapsedSec,
      })
    }

    xhr.onabort = () => {
      cleanup()
      reject(new DOMException('上传已取消', 'AbortError'))
    }

    xhr.onload = () => {
      cleanup()
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(xhr.responseText?.trim() || `七牛上传失败 (${xhr.status})`))
        return
      }
      try {
        const res = JSON.parse(xhr.responseText) as { key?: string; hash?: string }
        if (!res.key) {
          reject(new Error('七牛响应缺少 key'))
          return
        }
        resolve({
          key: res.key,
          hash: res.hash || localFileFingerprint(file),
        })
      } catch {
        reject(new Error('七牛响应解析失败'))
      }
    }

    xhr.onerror = () => {
      cleanup()
      reject(new Error('七牛上传网络错误'))
    }
    xhr.open('POST', uploadUrl)
    xhr.send(form)
  })
}

const RESUME_THRESHOLD = 16 * 1024 * 1024
const BLOCK_SIZE = 4 * 1024 * 1024
const BLOCK_CONCURRENCY = 4
const BLOCK_MAX_RETRIES = 3
const RESUME_CACHE_PREFIX = 'onij:qiniu-resume:v1:'
const RESUME_CACHE_TTL_MS = 12 * 3600 * 1000

interface ResumeCheckpoint {
  key: string
  ctxs: Array<string | null>
  updatedAt: number
}

function resumeStorageKey(file: File, folderPath: string[]): string {
  return `${RESUME_CACHE_PREFIX}${folderPath.join('/')}|${file.name}|${file.size}|${file.lastModified}`
}

function readCheckpoint(storageKey: string, blockCount: number): ResumeCheckpoint | null {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return null
    const parsed = JSON.parse(raw) as ResumeCheckpoint
    if (
      !parsed ||
      typeof parsed.key !== 'string' ||
      !Array.isArray(parsed.ctxs) ||
      parsed.ctxs.length !== blockCount ||
      Date.now() - (parsed.updatedAt || 0) > RESUME_CACHE_TTL_MS
    ) {
      localStorage.removeItem(storageKey)
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function writeCheckpoint(storageKey: string, cp: ResumeCheckpoint): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(cp))
  } catch {
    /* ignore quota errors */
  }
}

function clearCheckpoint(storageKey: string): void {
  try {
    localStorage.removeItem(storageKey)
  } catch {
    /* ignore */
  }
}

function urlSafeBase64(str: string): string {
  const bytes = new TextEncoder().encode(str)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_')
}

function normalizeUpHost(host: string, fallback: string): string {
  const raw = (host || fallback).replace(/\/$/, '')
  if (/^https?:\/\//i.test(raw)) return raw
  return `https://${raw}`
}

type ResumeRet = { ctx?: string; host?: string; key?: string; hash?: string }

function xhrBinary(
  url: string,
  token: string,
  body: Blob,
  contentType: string,
  onBytes?: (loaded: number) => void,
  signal?: AbortSignal,
): Promise<ResumeRet> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('上传已取消', 'AbortError'))
      return
    }
    const xhr = new XMLHttpRequest()
    const onAbort = () => xhr.abort()
    signal?.addEventListener('abort', onAbort, { once: true })
    const cleanup = () => signal?.removeEventListener('abort', onAbort)

    xhr.open('POST', url)
    xhr.setRequestHeader('Authorization', `UpToken ${token}`)
    xhr.setRequestHeader('Content-Type', contentType)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onBytes?.(e.loaded)
    }
    xhr.onabort = () => {
      cleanup()
      reject(new DOMException('上传已取消', 'AbortError'))
    }
    xhr.onload = () => {
      cleanup()
      onBytes?.(body.size)
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(xhr.responseText?.trim() || `七牛分片失败 (${xhr.status})`))
        return
      }
      try {
        resolve(JSON.parse(xhr.responseText) as ResumeRet)
      } catch {
        reject(new Error('七牛分片响应解析失败'))
      }
    }
    xhr.onerror = () => {
      cleanup()
      reject(new Error('七牛分片网络错误'))
    }
    xhr.send(body)
  })
}

async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new DOMException('上传已取消', 'AbortError')
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(t)
      reject(new DOMException('上传已取消', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function withBlockRetry<T>(
  fn: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  let lastErr: unknown
  for (let attempt = 0; attempt <= BLOCK_MAX_RETRIES; attempt++) {
    if (signal?.aborted) throw new DOMException('上传已取消', 'AbortError')
    try {
      return await fn()
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err
      lastErr = err
      if (attempt < BLOCK_MAX_RETRIES) {
        await sleepWithAbort(600 * Math.pow(2, attempt), signal)
      }
    }
  }
  throw lastErr
}

async function mapPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const idx = next
      next += 1
      out[idx] = await fn(items[idx], idx)
    }
  }
  const n = Math.min(Math.max(1, limit), items.length)
  await Promise.all(Array.from({ length: n }, () => worker()))
  return out
}

/** ≥16MB 按 4MB 块并行 mkblk，支持单块自动重试 + localStorage 断点续传 + 速度统计 + 取消 */
async function uploadViaResume(
  file: File,
  token: string,
  defaultKey: string,
  folderPath: string[],
  uploadUrl: string,
  onProgress?: QiniuUploadProgress,
  signal?: AbortSignal,
): Promise<{ key: string; hash: string }> {
  const host = normalizeUpHost(uploadUrl, uploadUrl)
  const blocks: Array<{ offset: number; size: number }> = []
  for (let offset = 0; offset < file.size; offset += BLOCK_SIZE) {
    blocks.push({ offset, size: Math.min(BLOCK_SIZE, file.size - offset) })
  }

  const cpKey = resumeStorageKey(file, folderPath)
  const existing = readCheckpoint(cpKey, blocks.length)
  const key = existing?.key || defaultKey
  const ctxs: Array<string | null> = existing ? [...existing.ctxs] : new Array(blocks.length).fill(null)

  const loaded = blocks.map((b, i) => (ctxs[i] ? b.size : 0))
  const initialLoaded = loaded.reduce((a, b) => a + b, 0)
  const resumedBlocks = ctxs.filter(Boolean).length
  const startedAt = performance.now()

  const bump = () => {
    const sum = loaded.reduce((a, b) => a + b, 0)
    const elapsedSec = Math.max(0.05, (performance.now() - startedAt) / 1000)
    const delta = Math.max(0, sum - initialLoaded)
    onProgress?.(Math.min(99, Math.max(0, Math.round((sum / file.size) * 100))), {
      loaded: sum,
      total: file.size,
      speedBps: delta / elapsedSec,
      resumedBlocks,
      totalBlocks: blocks.length,
    })
  }
  if (resumedBlocks > 0) bump()

  await mapPool(blocks, BLOCK_CONCURRENCY, async (block, idx) => {
    if (ctxs[idx]) return ctxs[idx]!
    const blob = file.slice(block.offset, block.offset + block.size)
    const ret = await withBlockRetry(
      () =>
        xhrBinary(
          `${host}/mkblk/${block.size}`,
          token,
          blob,
          'application/octet-stream',
          (n) => {
            loaded[idx] = n
            bump()
          },
          signal,
        ),
      signal,
    )
    if (!ret.ctx) throw new Error('七牛分片缺少 ctx')
    ctxs[idx] = ret.ctx
    loaded[idx] = block.size
    writeCheckpoint(cpKey, { key, ctxs, updatedAt: Date.now() })
    bump()
    return ret.ctx
  })

  const mkfileUrl = `${host}/mkfile/${file.size}/key/${urlSafeBase64(key)}`
  let done: ResumeRet
  try {
    done = await withBlockRetry(
      () => xhrBinary(mkfileUrl, token, new Blob([(ctxs as string[]).join(',')]), 'text/plain', undefined, signal),
      signal,
    )
  } catch (err) {
    // 若断点 ctx 已过期（701），清掉断点让下次重传
    if (err instanceof Error && /701|invalid ctx|expired/i.test(err.message)) {
      clearCheckpoint(cpKey)
    }
    throw err
  }
  clearCheckpoint(cpKey)
  onProgress?.(100, {
    loaded: file.size,
    total: file.size,
    speedBps: 0,
    resumedBlocks,
    totalBlocks: blocks.length,
  })
  return {
    key: done.key || key,
    hash: done.hash || localFileFingerprint(file),
  }
}

export async function uploadToQiniu(
  file: File,
  folderPath: string[] = [],
  onProgress?: QiniuUploadProgress,
  options?: QiniuUploadOptions,
): Promise<{ key: string; hash: string; url: string }> {
  const { token, uploadUrl, publicBase } = await getUploadCredentials()
  const uniqueFileName = generateUniqueFileName(file.name)
  const key =
    folderPath.length > 0 ? `${folderPath.join('/')}/${uniqueFileName}` : uniqueFileName

  const res =
    file.size >= RESUME_THRESHOLD
      ? await uploadViaResume(file, token, key, folderPath, uploadUrl, onProgress, options?.signal)
      : await uploadViaFormData(file, token, key, uploadUrl, onProgress, options?.signal)
  return {
    key: res.key,
    hash: res.hash,
    url: normalizeFileCdnUrl(`${publicBase}/${res.key}`),
  }
}

/** 根据浏览器 File 推断 proto FileType */
export function getFileTypeFromFile(file: File): FileType {
  const mime = file.type.toLowerCase()
  const ext = file.name.split('.').pop()?.toLowerCase() || ''

  if (mime.startsWith('audio/') || ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'wma'].includes(ext)) {
    return FileType.FT_Audio
  }
  if (
    mime.startsWith('image/') ||
    ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg', 'ico', 'heic'].includes(ext)
  ) {
    return FileType.FT_Image
  }
  if (
    mime.startsWith('video/') ||
    ['mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'wmv'].includes(ext)
  ) {
    return FileType.FT_Video
  }
  if (mime === 'application/pdf' || ext === 'pdf') {
    return FileType.FT_Pdf
  }
  if (
    ['doc', 'docx'].includes(ext) ||
    mime.includes('wordprocessingml') ||
    mime === 'application/msword'
  ) {
    return FileType.FT_Word
  }
  if (['xls', 'xlsx'].includes(ext) || mime.includes('spreadsheetml') || mime === 'application/vnd.ms-excel') {
    return FileType.FT_Excel
  }
  if (
    ['ppt', 'pptx'].includes(ext) ||
    mime.includes('presentationml') ||
    mime === 'application/vnd.ms-powerpoint'
  ) {
    return FileType.FT_PowerPoint
  }
  if (
    mime.startsWith('text/') ||
    ['txt', 'lrc', 'md', 'json', 'xml', 'csv'].includes(ext)
  ) {
    if (ext === 'csv' || mime === 'text/csv') return FileType.FT_CSV
    return FileType.FT_Text
  }
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2'].includes(ext) || mime.includes('zip') || mime.includes('compressed')) {
    return FileType.FT_Archive
  }
  if (
    ['js', 'ts', 'jsx', 'tsx', 'vue', 'go', 'py', 'java', 'c', 'cpp', 'h', 'rs', 'sh'].includes(ext)
  ) {
    return FileType.FT_Code
  }
  if (['exe', 'msi', 'dmg', 'app', 'deb', 'rpm'].includes(ext) || mime === 'application/octet-stream') {
    if (['exe', 'msi', 'dmg', 'app'].includes(ext)) return FileType.FT_Executable
  }

  return FileType.FT_Unknown
}

export function batchUploadToQiniu(
  files: File[],
  folderPath: string[] = [],
): Promise<Array<{ key: string; hash: string; url: string; file: File }>> {
  return Promise.all(
    files.map((file) =>
      uploadToQiniu(file, folderPath).then((result) => ({
        ...result,
        file,
      })),
    ),
  )
}

export function resolveQiniuCdnUrl(url: string): string {
  const fixed = normalizeFileCdnUrl(url)
  if (!fixed || !import.meta.env.DEV) return fixed
  const origin = (import.meta.env.VITE_QINIU_CDN_ORIGIN as string | undefined)?.replace(/\/$/, '')
  if (!origin || /onij\.fun/i.test(origin)) return fixed
  return fixed.replace(/^https?:\/\/cloud\.onij\.fun(?=\/|$)/i, origin)
}

/** 经后端 /file/preview 拉取并触发本地下载 */
export async function downloadFileBlob(url: string, filename: string) {
  const resp = await fetch(url)
  if (!resp.ok) throw new Error(`download failed: ${resp.status}`)
  const blob = await resp.blob()
  const objectUrl = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = objectUrl
  a.download = filename
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(objectUrl)
}

/** 七牛私有链接触发下载：绝不在已带 token= 的签名链接后硬拼 attname（会破坏签名导致 401） */
export function downloadByPrivateUrl(url: string, filename?: string) {
  if (!url) return

  let href = resolveQiniuCdnUrl(url)
  const name = filename?.trim()
  const alreadySigned = /[?&]token=/.test(href)
  if (name && !alreadySigned && !/[?&]attname=/.test(href) && !/\/file\/preview\b/.test(href)) {
    const sep = href.includes('?') ? '&' : '?'
    href = `${href}${sep}attname=${encodeURIComponent(name)}`
  }

  const a = document.createElement('a')
  a.href = href
  a.style.display = 'none'
  a.rel = 'noopener noreferrer'
  if (name) a.download = name
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}
