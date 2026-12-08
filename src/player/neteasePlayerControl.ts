/**
 * 全局音频由 NeteaseAudioHost 绑定；抽屉/顶栏/MediaSession 通过此处触发播放暂停与进度跳转。
 */
type ToggleFn = () => void
type SeekPercentFn = (percent: number) => void
type SeekSecFn = (sec: number) => void
type PlayFn = () => void
type PauseFn = () => void

let togglePlayImpl: ToggleFn | null = null
let seekPercentImpl: SeekPercentFn | null = null
let seekSecImpl: SeekSecFn | null = null
let playImpl: PlayFn | null = null
let pauseImpl: PauseFn | null = null

export const neteasePlayerControl = {
  bindTogglePlay(fn: ToggleFn) {
    togglePlayImpl = fn
  },
  togglePlay() {
    togglePlayImpl?.()
  },
  bindSeekPercent(fn: SeekPercentFn) {
    seekPercentImpl = fn
  },
  /** 0–100，对应整首进度 */
  seekToPercent(percent: number) {
    seekPercentImpl?.(percent)
  },
  bindSeekSec(fn: SeekSecFn) {
    seekSecImpl = fn
  },
  /** 跳转到指定秒数 */
  seekToSec(sec: number) {
    seekSecImpl?.(sec)
  },
  bindPlay(fn: PlayFn) {
    playImpl = fn
  },
  play() {
    playImpl?.()
  },
  bindPause(fn: PauseFn) {
    pauseImpl = fn
  },
  pause() {
    pauseImpl?.()
  },
}
