import { onMounted, onUnmounted } from 'vue'
import { usePlayQueueStore } from '@/store/playQueue'
import { useVideoPlayerStore } from '@/store/videoPlayer'
import { neteasePlayerControl } from '@/player/neteasePlayerControl'

function isSpaceKey(e: KeyboardEvent): boolean {
  return e.code === 'Space' || e.key === ' '
}

function isSpaceBlockedTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  return Boolean(
    target.closest('[contenteditable="true"], [role="textbox"], [role="combobox"], [role="searchbox"]'),
  )
}

/** 全局空格播放/暂停歌曲（在任意路由生效；输入框与视频弹窗内让位） */
export function useGlobalPlaybackShortcut() {
  const playQueue = usePlayQueueStore()
  const videoPlayer = useVideoPlayerStore()

  function shouldHandle(e: KeyboardEvent): boolean {
    if (!isSpaceKey(e)) return false
    if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false
    if (videoPlayer.opened) return false
    if (isSpaceBlockedTarget(e.target)) return false
    return true
  }

  function onKeydown(e: KeyboardEvent) {
    if (!shouldHandle(e)) return
    e.preventDefault()
    if (e.repeat) return

    if (!playQueue.nowPlaying && playQueue.queue.length > 0) {
      playQueue.startIfIdle()
      return
    }
    if (playQueue.nowPlaying) {
      neteasePlayerControl.togglePlay()
    }
  }

  function onKeySuppress(e: KeyboardEvent) {
    if (!shouldHandle(e)) return
    e.preventDefault()
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeydown, true)
    window.addEventListener('keypress', onKeySuppress, true)
    window.addEventListener('keyup', onKeySuppress, true)
  })
  onUnmounted(() => {
    window.removeEventListener('keydown', onKeydown, true)
    window.removeEventListener('keypress', onKeySuppress, true)
    window.removeEventListener('keyup', onKeySuppress, true)
  })
}
