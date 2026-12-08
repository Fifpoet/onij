import { ref, computed, watch } from 'vue'
import { usePlayQueueStore } from '@/store/playQueue'
import { fetchLyricRaw } from '@/api/netease/lyric'
import { parseLrc, activeLrcIndex, type LrcLine } from '@/util/lrc'

const lines = ref<LrcLine[]>([])
const lyricError = ref('')
const loading = ref(false)
let loadToken = 0
let loadedSongId: number | undefined

async function loadLyricsForSong(songId: number | undefined, force = false) {
  if (!force && songId !== undefined && songId === loadedSongId && (loading.value || lines.value.length > 0 || lyricError.value !== '')) {
    return
  }
  loadedSongId = songId
  const token = ++loadToken
  if (!songId) {
    lines.value = []
    lyricError.value = ''
    loading.value = false
    return
  }
  loading.value = true
  lines.value = []
  lyricError.value = ''
  try {
    const raw = await fetchLyricRaw(songId)
    if (token !== loadToken) return
    lines.value = parseLrc(raw)
    if (!lines.value.length) lyricError.value = '暂无歌词'
  } catch {
    if (token !== loadToken) return
    lyricError.value = '歌词加载失败'
    lines.value = []
  } finally {
    if (token === loadToken) loading.value = false
  }
}

/** 顶栏底栏 / 手机歌词页 / MediaSession 共用歌词数据 */
export function usePlayerLyrics() {
  const playQueue = usePlayQueueStore()

  const activeIdx = computed(() => activeLrcIndex(lines.value, playQueue.playbackCurrentSec))

  /** 当前有效歌词句（无歌词 / 加载中 / 前奏期间返回空串，适合锁屏与系统媒体中心） */
  const activeLyricLine = computed(() => {
    if (!playQueue.nowPlaying || loading.value || lyricError.value) return ''
    const idx = activeIdx.value
    if (idx < 0) return ''
    return lines.value[idx]?.text?.trim() ?? ''
  })

  const currentLineText = computed(() => {
    const song = playQueue.nowPlaying
    if (!song) return '暂无播放'
    if (loading.value) return '歌词加载中…'
    if (lyricError.value) return lyricError.value
    const idx = activeIdx.value
    if (idx >= 0 && lines.value[idx]?.text) return lines.value[idx].text
    if (lines.value.length > 0) return lines.value[0].text
    return song.name
  })

  watch(
    () => playQueue.nowPlaying?.id,
    (id) => {
      void loadLyricsForSong(id)
    },
    { immediate: true },
  )

  return {
    lines,
    lyricError,
    loading,
    activeIdx,
    activeLyricLine,
    currentLineText,
    reloadLyrics: () => loadLyricsForSong(playQueue.nowPlaying?.id, true),
  }
}
