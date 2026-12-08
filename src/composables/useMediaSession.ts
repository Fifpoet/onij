import { computed, onBeforeUnmount, watch } from 'vue'
import { usePlayQueueStore } from '@/store/playQueue'
import { useVideoPlayerStore } from '@/store/videoPlayer'
import { usePlayerLyrics } from '@/composables/usePlayerLyrics'
import { neteasePlayerControl } from '@/player/neteasePlayerControl'
import type { ViewMusicListItem } from '@/api/view/music'

const DEFAULT_COVER =
  'https://p1.music.126.net/6y-UleORITEDbvrOLV0Q8A==/5639395138885805.jpg'

function isSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'mediaSession' in navigator &&
    typeof MediaMetadata !== 'undefined'
  )
}

function normalizeArtworkUrl(raw?: string): string {
  const src = (raw || '').trim() || DEFAULT_COVER
  if (src.startsWith('http://') && src.includes('music.126.net')) {
    return 'https://' + src.slice('http://'.length)
  }
  return src
}

function buildArtwork(raw?: string): MediaImage[] {
  const base = normalizeArtworkUrl(raw)
  if (base.includes('music.126.net') && !base.includes('?')) {
    return [
      { src: `${base}?param=96y96`, sizes: '96x96', type: 'image/jpeg' },
      { src: `${base}?param=192y192`, sizes: '192x192', type: 'image/jpeg' },
      { src: `${base}?param=512y512`, sizes: '512x512', type: 'image/jpeg' },
    ]
  }
  return [{ src: base, sizes: '512x512', type: 'image/jpeg' }]
}

function formatArtists(song: ViewMusicListItem): string {
  const list =
    song.display_artists && song.display_artists.length > 0
      ? song.display_artists
      : song.artists
  return (list ?? [])
    .map((a) => a.artist_name?.trim())
    .filter(Boolean)
    .join(' / ')
}

function setActionSafe(
  action: MediaSessionAction,
  handler: MediaSessionActionHandler | null,
) {
  if (!isSupported()) return
  try {
    navigator.mediaSession.setActionHandler(action, handler)
  } catch {
    /* 浏览器不支持该动作时静默跳过 */
  }
}

/**
 * 对接浏览器 Media Session API：
 * - 手机锁屏 / Windows SMTC / macOS 控制中心 / 蓝牙耳机显示封面、歌名、进度条与上下曲控制
 * - 实时歌词行同步到系统面板副标题（artist 字段），无歌词或前奏时优雅回退为歌手名
 * - 云盘视频播放器打开时自动让位，关闭后恢复歌曲元数据与控制
 */
export function useMediaSession() {
  if (!isSupported()) return

  const playQueue = usePlayQueueStore()
  const videoPlayer = useVideoPlayerStore()
  const { activeLyricLine } = usePlayerLyrics()

  let lastMetaSignature = ''
  let lastPosSyncAt = 0
  let lastSyncedPosition = -1
  let lastSyncedDuration = -1

  const canGoPrev = computed(() => playQueue.hasPrevious || !!playQueue.nowPlaying)
  const canGoNext = computed(() => playQueue.queue.length > 0)

  function syncMetadata(force = false) {
    if (videoPlayer.opened) return
    const song = playQueue.nowPlaying
    if (!song) {
      if (lastMetaSignature !== '') {
        lastMetaSignature = ''
        navigator.mediaSession.metadata = null
      }
      return
    }

    const artistText = formatArtists(song)
    const albumText = (song.album_name || '').trim()
    const lyric = activeLyricLine.value
    const title = song.name || 'ONIJ'
    const artistLine = lyric || artistText || 'ONIJ'
    const albumLine = [artistText, albumText].filter(Boolean).join(' · ')
    const artworkSrc = normalizeArtworkUrl(song.cover_file_url)
    const sig = `${song.id}\n${title}\n${artistLine}\n${albumLine}\n${artworkSrc}`

    if (!force && sig === lastMetaSignature) return
    lastMetaSignature = sig

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist: artistLine,
        album: albumLine,
        artwork: buildArtwork(song.cover_file_url),
      })
    } catch {
      /* ignore */
    }
  }

  function syncPlaybackState() {
    if (videoPlayer.opened) return
    if (!playQueue.nowPlaying) {
      navigator.mediaSession.playbackState = 'none'
      return
    }
    navigator.mediaSession.playbackState = playQueue.isPlaying ? 'playing' : 'paused'
  }

  function syncPositionState(force = false) {
    if (videoPlayer.opened) return
    if (typeof navigator.mediaSession.setPositionState !== 'function') return
    const song = playQueue.nowPlaying
    const d = playQueue.playbackDurationSec
    const p = playQueue.playbackCurrentSec
    if (!song || !Number.isFinite(d) || d <= 0 || !Number.isFinite(p) || p < 0) {
      return
    }

    const clamped = Math.min(d, Math.max(0, p))
    const now = Date.now()
    const durationChanged = Math.abs(d - lastSyncedDuration) > 0.5
    const expectedPos =
      lastSyncedPosition >= 0 && playQueue.isPlaying
        ? lastSyncedPosition + (now - lastPosSyncAt) / 1000
        : lastSyncedPosition
    const drifted = lastSyncedPosition < 0 || Math.abs(clamped - expectedPos) > 1.5

    if (!force && !durationChanged && !drifted && now - lastPosSyncAt < 3000) {
      return
    }

    lastPosSyncAt = now
    lastSyncedPosition = clamped
    lastSyncedDuration = d

    try {
      navigator.mediaSession.setPositionState({
        duration: d,
        playbackRate: 1,
        position: clamped,
      })
    } catch {
      /* ignore */
    }
  }

  function syncActionHandlers() {
    if (videoPlayer.opened) {
      clearActionHandlers()
      return
    }

    setActionSafe('play', () => {
      if (!playQueue.nowPlaying && playQueue.queue.length > 0) {
        playQueue.startIfIdle()
        return
      }
      neteasePlayerControl.play()
    })

    setActionSafe('pause', () => {
      neteasePlayerControl.pause()
    })

    setActionSafe('stop', () => {
      neteasePlayerControl.pause()
    })

    setActionSafe(
      'previoustrack',
      canGoPrev.value
        ? () => {
            if (playQueue.hasPrevious) {
              playQueue.skipToPrevious()
            } else if (playQueue.nowPlaying) {
              neteasePlayerControl.seekToSec(0)
            }
          }
        : null,
    )

    setActionSafe(
      'nexttrack',
      canGoNext.value
        ? () => {
            playQueue.skipToNext()
          }
        : null,
    )

    setActionSafe('seekto', (details) => {
      if (typeof details.seekTime !== 'number' || !Number.isFinite(details.seekTime)) return
      neteasePlayerControl.seekToSec(details.seekTime)
      syncPositionState(true)
    })

    setActionSafe('seekbackward', (details) => {
      const offset = details.seekOffset || 10
      neteasePlayerControl.seekToSec(Math.max(0, playQueue.playbackCurrentSec - offset))
      syncPositionState(true)
    })

    setActionSafe('seekforward', (details) => {
      const offset = details.seekOffset || 10
      const d = playQueue.playbackDurationSec
      const next = playQueue.playbackCurrentSec + offset
      neteasePlayerControl.seekToSec(d > 0 ? Math.min(d, next) : next)
      syncPositionState(true)
    })
  }

  function clearActionHandlers() {
    const actions: MediaSessionAction[] = [
      'play',
      'pause',
      'stop',
      'previoustrack',
      'nexttrack',
      'seekto',
      'seekbackward',
      'seekforward',
    ]
    for (const a of actions) setActionSafe(a, null)
  }

  watch(
    () => [playQueue.nowPlaying, activeLyricLine.value] as const,
    () => {
      syncMetadata()
    },
    { immediate: true },
  )

  watch(
    () => [playQueue.nowPlaying?.id, playQueue.isPlaying] as const,
    () => {
      syncPlaybackState()
      syncPositionState(true)
    },
    { immediate: true },
  )

  watch(
    () => [playQueue.playbackDurationSec, playQueue.playbackCurrentSec] as const,
    () => {
      syncPositionState(false)
    },
  )

  watch(
    () => [canGoPrev.value, canGoNext.value] as const,
    () => {
      syncActionHandlers()
    },
    { immediate: true },
  )

  watch(
    () => videoPlayer.opened,
    (opened) => {
      if (opened) {
        clearActionHandlers()
      } else {
        syncActionHandlers()
        syncMetadata(true)
        syncPlaybackState()
        syncPositionState(true)
      }
    },
  )

  onBeforeUnmount(() => {
    clearActionHandlers()
  })
}
