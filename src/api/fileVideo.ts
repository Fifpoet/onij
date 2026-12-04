import { post } from '../util/http'
import { toDirectCdnUrl, toProxyCdnUrl } from '@/util/qiniuCdn'

const PLAY_TIMEOUT_MS = 60000

export type VideoPlayMode = 'mp4' | 'hls' | 'processing' | 'unsupported'

export type PlayFileVideoResp = {
  code: number
  message: string
  name?: string
  mode: VideoPlayMode
  url?: string
  playlist?: string
  /** 七牛直连 CDN 播放地址（优先满速） */
  directUrl?: string
  /** VPS /cdn 反代兜底地址（直连失败时自动切换） */
  proxyUrl?: string
  directPlaylist?: string
  proxyPlaylist?: string
  duration_ms: number
}

export type FileVideoMarker = {
  id: number
  file_id: number
  time_ms: number
  label: string
}

type MarkerListResp = {
  code: number
  message: string
  markers: FileVideoMarker[]
}

type MarkerOkResp = {
  code: number
  message: string
}

function rewritePlaylistUrls(text: string, mapper: (u: string) => string): string {
  return text.replace(/https?:\/\/(?:cloud\.onij\.fun|onij\.fun\/cdn)\/[^\s"']+/gi, mapper)
}

export const PlayFileVideo = async (fileId: number): Promise<PlayFileVideoResp> => {
  const resp = (await post(
    '/file/video/play',
    { file_id: fileId },
    { timeout: PLAY_TIMEOUT_MS },
  )) as PlayFileVideoResp
  if (resp.url) {
    resp.directUrl = toDirectCdnUrl(resp.url)
    resp.proxyUrl = toProxyCdnUrl(resp.url)
    resp.url = resp.directUrl
  }
  if (resp.playlist) {
    resp.directPlaylist = rewritePlaylistUrls(resp.playlist, toDirectCdnUrl)
    resp.proxyPlaylist = rewritePlaylistUrls(resp.playlist, toProxyCdnUrl)
    resp.playlist = resp.directPlaylist
  }
  return resp
}

export const ListFileVideoMarkers = async (fileId: number): Promise<MarkerListResp> => {
  const resp = (await post('/file/video/marker/list', { file_id: fileId })) as MarkerListResp
  resp.markers = resp.markers ?? []
  return resp
}

export const SaveFileVideoMarkers = async (
  fileId: number,
  markers: Array<Pick<FileVideoMarker, 'time_ms' | 'label'> & { id?: number }>,
): Promise<MarkerListResp> => {
  const resp = (await post('/file/video/marker/save', {
    file_id: fileId,
    markers,
  })) as MarkerListResp
  resp.markers = resp.markers ?? []
  return resp
}

export const DeleteFileVideoMarker = async (id: number): Promise<MarkerOkResp> => {
  return post('/file/video/marker/delete', { id }) as Promise<MarkerOkResp>
}
