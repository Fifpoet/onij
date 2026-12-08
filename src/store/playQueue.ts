import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { ViewMusicListItem } from '@/api/view/music'

export type PlayQueueMode = 'sequential' | 'shuffle'

const HISTORY_LIMIT = 50

export const usePlayQueueStore = defineStore(
  'playQueue',
  () => {
    const queue = ref<ViewMusicListItem[]>([])
    const history = ref<ViewMusicListItem[]>([])
    const nowPlaying = ref<ViewMusicListItem | null>(null)
    const playMode = ref<PlayQueueMode>('sequential')
    const isPlaying = ref(false)
    /** 音量 0–100，同步到 HTMLAudioElement.volume */
    const volume = ref(85)
    /** 当前播放进度（秒），由 NeteaseAudioHost 写入 */
    const playbackCurrentSec = ref(0)
    /** 当前曲目总时长（秒） */
    const playbackDurationSec = ref(0)
    /** 正在拖动进度条时暂停用 timeupdate 覆盖 UI */
    const playbackSeeking = ref(false)
    /** 从他人同步后，等播放 URL / loadedmetadata 再 seek；不持久化 */
    const pendingSeekSec = ref<number | null>(null)

    const queueLength = computed(() => queue.value.length)
    const hasCurrent = computed(() => nowPlaying.value !== null)
    const hasPrevious = computed(() => history.value.length > 0)

    function pushHistory(song: ViewMusicListItem | null | undefined) {
      if (!song) return
      const last = history.value[history.value.length - 1]
      if (last?.id === song.id) return
      history.value.push(cloneSong(song))
      if (history.value.length > HISTORY_LIMIT) {
        history.value.splice(0, history.value.length - HISTORY_LIMIT)
      }
    }

    function isInQueueOrPlaying(id: number): boolean {
      if (nowPlaying.value?.id === id) return true
      return queue.value.some((s) => s.id === id)
    }

    /** 加入队列；若无在播则直接开始播放该曲 */
    function enqueue(song: ViewMusicListItem): 'added' | 'playing' | 'duplicate' {
      if (isInQueueOrPlaying(song.id)) return 'duplicate'
      const item = cloneSong(song)
      if (!nowPlaying.value) {
        nowPlaying.value = item
        resetPlaybackProgress()
        return 'playing'
      }
      queue.value.push(item)
      return 'added'
    }

    /** 按顺序批量加入队列；若当前无在播则第一首立即播放 */
    function enqueueMany(songs: ViewMusicListItem[]): 'playing' | 'added' | 'empty' {
      if (songs.length === 0) return 'empty'
      let result: 'playing' | 'added' = 'added'
      for (const song of songs) {
        const r = enqueue(song)
        if (r === 'playing') result = 'playing'
      }
      return result
    }

    /** 从待播队列取下「下一首」（随机模式只随机下标，不整体重排） */
    function takeNextFromQueue(): ViewMusicListItem | null {
      if (queue.value.length === 0) return null
      if (playMode.value === 'sequential') {
        return queue.value.shift()!
      }
      const i = Math.floor(Math.random() * queue.value.length)
      return queue.value.splice(i, 1)[0]!
    }

    /** 开始播放：若当前无在播则从队列取下一首 */
    function startIfIdle() {
      if (nowPlaying.value) return
      const next = takeNextFromQueue()
      if (next) nowPlaying.value = next
    }

    /** 当前曲自然播放结束：已在播的压入历史栈，再取下一首 */
    function advanceAfterEnded() {
      pendingSeekSec.value = null
      pushHistory(nowPlaying.value)
      nowPlaying.value = null
      isPlaying.value = false
      const next = takeNextFromQueue()
      if (next) {
        nowPlaying.value = next
      }
    }

    /** 手动下一曲：当前曲压入历史栈，从队列取下一首并切歌；队列为空则停止在播 */
    function skipToNext() {
      pendingSeekSec.value = null
      pushHistory(nowPlaying.value)
      const next = takeNextFromQueue()
      if (next) {
        nowPlaying.value = next
        resetPlaybackProgress()
      } else {
        nowPlaying.value = null
        isPlaying.value = false
        resetPlaybackProgress()
      }
    }

    /** 上一曲：从历史栈弹出上一首播放，并将当前在播曲目插回队首以便再切回 */
    function skipToPrevious(): boolean {
      if (history.value.length === 0) return false
      const prev = history.value.pop()!
      const cur = nowPlaying.value
      pendingSeekSec.value = null
      removeFromQueue(prev.id)
      if (cur && cur.id !== prev.id) {
        removeFromQueue(cur.id)
        queue.value.unshift(cloneSong(cur))
      }
      nowPlaying.value = prev
      resetPlaybackProgress()
      return true
    }

    function setPlaying(playing: boolean) {
      isPlaying.value = playing
    }

    function setPlayMode(mode: PlayQueueMode) {
      playMode.value = mode
    }

    function togglePlayMode() {
      playMode.value = playMode.value === 'sequential' ? 'shuffle' : 'sequential'
    }

    function setPlaybackProgress(currentSec: number, durationSec: number) {
      playbackCurrentSec.value = Number.isFinite(currentSec) && currentSec >= 0 ? currentSec : 0
      playbackDurationSec.value =
        Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0
    }

    function setPlaybackSeeking(seeking: boolean) {
      playbackSeeking.value = seeking
    }

    function resetPlaybackProgress() {
      playbackCurrentSec.value = 0
      playbackDurationSec.value = 0
    }

    function clearPendingSeek() {
      pendingSeekSec.value = null
    }

    function consumePendingSeek(): number | null {
      const v = pendingSeekSec.value
      pendingSeekSec.value = null
      return v
    }

    /**
     * 用对方的在播 + 队列整表覆盖自己（含清空己方原队列），记下待 seek 秒数。
     * 不要走 playNow（会把当前曲插回队首并把进度清零）。
     */
    function replaceFromPresence(payload: {
      nowPlaying: ViewMusicListItem | null
      queue: ViewMusicListItem[]
      progressSec: number
    }) {
      queue.value = (payload.queue ?? []).slice(0, 80).map(cloneSong)
      if (!payload.nowPlaying) {
        nowPlaying.value = null
        isPlaying.value = false
        pendingSeekSec.value = null
        resetPlaybackProgress()
        return
      }
      const sec =
        Number.isFinite(payload.progressSec) && payload.progressSec > 0 ? payload.progressSec : 0
      pendingSeekSec.value = sec
      playbackCurrentSec.value = sec
      nowPlaying.value = cloneSong(payload.nowPlaying)
    }

    function setVolume(v: number) {
      const n = Math.round(Math.min(100, Math.max(0, v)))
      volume.value = n
    }

    function removeFromQueue(id: number) {
      queue.value = queue.value.filter((s) => s.id !== id)
    }

    /** 将待播曲目移到队首 */
    function moveToQueueTop(id: number) {
      const idx = queue.value.findIndex((s) => s.id === id)
      if (idx <= 0) return
      const [item] = queue.value.splice(idx, 1)
      queue.value.unshift(item)
    }

    function clearQueue() {
      queue.value = []
    }

    function cloneSong(s: ViewMusicListItem): ViewMusicListItem {
      return {
        ...s,
        artists: s.artists?.map((a) => ({ ...a })) ?? [],
      }
    }

    /** 按网易云歌曲 id 更新队列、历史栈与在播项的 mv_url */
    function patchMvUrl(thirdId: number, mvUrl: string) {
      const url = mvUrl.trim()
      if (nowPlaying.value?.id === thirdId) {
        nowPlaying.value = {
          ...nowPlaying.value,
          mv_url: url || undefined,
        }
      }
      queue.value = queue.value.map((s) =>
        s.id === thirdId ? { ...s, mv_url: url || undefined } : s,
      )
      history.value = history.value.map((s) =>
        s.id === thirdId ? { ...s, mv_url: url || undefined } : s,
      )
    }

    /**
     * 插队立即播放：目标曲从队列移除并设为在播，原在播记入历史栈。
     * requeuePrevious 为 true 时，当前在播（若有且不同曲）插回队首。
     */
    function playNow(song: ViewMusicListItem, options?: { requeuePrevious?: boolean }) {
      pendingSeekSec.value = null
      const requeuePrevious = options?.requeuePrevious !== false
      const incoming = cloneSong(song)
      const prev = nowPlaying.value

      removeFromQueue(incoming.id)

      if (prev && prev.id !== incoming.id) {
        pushHistory(prev)
        if (requeuePrevious) {
          queue.value.unshift(cloneSong(prev))
        }
      }

      nowPlaying.value = incoming
      resetPlaybackProgress()
    }

    return {
      queue,
      history,
      nowPlaying,
      playMode,
      isPlaying,
      volume,
      playbackCurrentSec,
      playbackDurationSec,
      playbackSeeking,
      pendingSeekSec,
      queueLength,
      hasCurrent,
      hasPrevious,
      isInQueueOrPlaying,
      enqueue,
      enqueueMany,
      takeNextFromQueue,
      startIfIdle,
      advanceAfterEnded,
      setPlaying,
      setPlayMode,
      togglePlayMode,
      setPlaybackProgress,
      setPlaybackSeeking,
      resetPlaybackProgress,
      setVolume,
      removeFromQueue,
      moveToQueueTop,
      clearQueue,
      playNow,
      skipToNext,
      skipToPrevious,
      patchMvUrl,
      clearPendingSeek,
      consumePendingSeek,
      replaceFromPresence,
    }
  },
  {
    persist: {
      paths: ['queue', 'history', 'nowPlaying', 'playMode', 'volume'],
    },
  },
)
