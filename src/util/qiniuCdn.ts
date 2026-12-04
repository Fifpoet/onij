/** 签名用 HTTPS 自定义 CDN 域；默认保留 /cdn 回退能力以兼容偶发家宽 DNS 问题 */
const QINIU_BIND_ORIGIN = 'https://cloud.onij.fun'
const QINIU_HTTPS_PROXY = 'https://onij.fun/cdn'

const DIRECT_FALLBACK_KEY = 'onij:cdn:useProxyFallback'

export function shouldUseCdnProxyFallback(): boolean {
  try {
    return sessionStorage.getItem(DIRECT_FALLBACK_KEY) === '1'
  } catch {
    return false
  }
}

export function markCdnProxyFallback(useProxy: boolean): void {
  try {
    if (useProxy) sessionStorage.setItem(DIRECT_FALLBACK_KEY, '1')
    else sessionStorage.removeItem(DIRECT_FALLBACK_KEY)
  } catch {
    /* ignore */
  }
}

/** 强制转为七牛边缘 CDN 直连 URL（满速拉流，不经 VPS 带宽转发） */
export function toDirectCdnUrl(url: string): string {
  if (!url) return url
  let next = url.replace(
    /^https?:\/\/onij\.fun\/cdn(?=\/|$)/i,
    QINIU_BIND_ORIGIN,
  )
  next = next.replace(
    /^https?:\/\/onij\.fun(?=\/(?:tran|cloud|practice|ts)\b)/i,
    QINIU_BIND_ORIGIN,
  )
  next = next.replace(/^http:\/\/cloud\.onij\.fun(?=\/|$)/i, QINIU_BIND_ORIGIN)
  return next
}

/** 转为同源反代 URL（https://onij.fun/cdn/...），用于直连不可达时的自动兜底 */
export function toProxyCdnUrl(url: string): string {
  if (!url) return url
  const direct = toDirectCdnUrl(url)
  return direct.replace(/^https?:\/\/cloud\.onij\.fun(?=\/|$)/i, QINIU_HTTPS_PROXY)
}

/** 修正误签主站域名；生产把 cloud.onij.fun 换成 https://onij.fun/cdn（图片等轻量资源兜底用） */
export function normalizeFileCdnUrl(url: string): string {
  if (!url) return url
  if (/^https?:\/\/onij\.fun\/cdn(\/|$)/i.test(url)) return url
  let next = url.replace(
    /^https?:\/\/onij\.fun(?=\/(?:tran|cloud|practice|ts)\b)/i,
    QINIU_BIND_ORIGIN,
  )
  if (import.meta.env.PROD) {
    next = next.replace(/^https?:\/\/cloud\.onij\.fun(?=\/|$)/i, QINIU_HTTPS_PROXY)
  }
  return next
}
