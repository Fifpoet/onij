<template>
  <div
    v-if="opened"
    class="video-host"
    role="dialog"
    aria-modal="true"
    aria-label="视频播放"
    @click.self="onClose"
  >
    <div
      ref="panelRef"
      class="video-host__panel"
      :class="{ 'video-host__panel--chrome-hidden': !chromeShown && playing && status === 'ready' }"
      @click.stop
      @mousemove="onPanelActivity"
      @mouseleave="onPanelLeave"
    >
      <!-- 顶部沉浸标题栏 -->
      <div
        class="video-host__topbar"
        :class="{ 'video-host__topbar--shown': chromeShown || !playing || status !== 'ready' }"
        @mouseenter="onChromeEnter"
        @mouseleave="onChromeLeave"
      >
        <div class="video-host__title-wrap">
          <span class="video-host__title" :title="videoTitle">{{ videoTitle || '视频播放' }}</span>
          <button
            v-if="status === 'ready' && canSwitchRoute"
            type="button"
            class="video-host__route-pill"
            :title="usingProxy ? '当前走反代通道，点击切换为 CDN 直连' : '当前走七牛 CDN 直连，点击切换为反代'"
            @click="toggleCdnRoute"
          >
            {{ usingProxy ? '反代通道' : 'CDN 直连' }}
          </button>
          <span v-if="playMode === 'hls' && status === 'ready'" class="video-host__mode-pill">HLS</span>
        </div>
        <button
          type="button"
          class="video-host__close"
          aria-label="关闭播放器"
          @click="onClose"
        >
          <n-icon :component="CloseOutline" :size="20" />
        </button>
      </div>

      <!-- 视频舞台 -->
      <div class="video-host__stage">
        <div v-if="status === 'loading'" class="video-host__hint">
          <div class="video-host__spinner" />
          <p>正在加载视频…</p>
        </div>
        <div v-else-if="status === 'processing'" class="video-host__hint">
          <div class="video-host__spinner" />
          <p>{{ statusHint || '视频处理中，请稍后刷新' }}</p>
          <n-button quaternary type="primary" @click="loadPlay">
            <template #icon>
              <n-icon :component="RefreshOutline" />
            </template>
            刷新状态
          </n-button>
        </div>
        <div v-else-if="status === 'error'" class="video-host__hint">
          <p>{{ statusHint || '无法播放' }}</p>
          <div class="video-host__hint-actions">
            <n-button quaternary type="primary" @click="loadPlay">
              <template #icon>
                <n-icon :component="RefreshOutline" />
              </template>
              重试
            </n-button>
            <n-button v-if="canSwitchRoute" quaternary @click="toggleCdnRoute">
              {{ usingProxy ? '改用 CDN 直连' : '改用反代通道' }}
            </n-button>
          </div>
        </div>

        <video
          v-show="status === 'ready'"
          ref="videoRef"
          class="video-host__el"
          playsinline
          preload="auto"
          @timeupdate="onTime"
          @progress="onProgress"
          @loadedmetadata="onMeta"
          @durationchange="onTime"
          @waiting="onWaiting"
          @seeking="onWaiting"
          @playing="onPlaying"
          @canplay="onCanPlay"
          @pause="onPause"
          @ended="onEnded"
          @error="onVideoError"
          @click="onVideoClick"
          @dblclick="toggleFullscreen"
          @volumechange="onVolumeFromEl"
        />

        <!-- 缓冲加载圈 -->
        <div v-if="status === 'ready' && buffering" class="video-host__buffering">
          <div class="video-host__spinner" />
        </div>

        <!-- 暂停居中播放大按钮 -->
        <button
          v-if="status === 'ready' && !playing && !buffering"
          type="button"
          class="video-host__center-play"
          aria-label="播放"
          @click="togglePlay"
        >
          <n-icon :component="PlayOutline" :size="36" />
        </button>

        <!-- 快捷键/续播轻提示 OSD -->
        <transition name="osd-fade">
          <div v-if="osdText" class="video-host__osd">{{ osdText }}</div>
        </transition>

        <!-- 底部控制条 -->
        <div
          class="video-host__footer"
          :class="{ 'video-host__footer--shown': chromeShown || !playing || status !== 'ready' }"
          @mouseenter="onChromeEnter"
          @mouseleave="onChromeLeave"
        >
          <VideoMarkerBar
            :duration="duration"
            :current-time="currentTime"
            :buffered-time="bufferedTime"
            :markers="markers"
            @seek="seekTo"
          />

          <div class="video-host__row">
            <div class="video-host__cluster">
              <n-tooltip>
                <template #trigger>
                  <n-button text circle :focusable="false" :aria-label="playing ? '暂停' : '播放'" @click="togglePlay">
                    <n-icon :component="playing ? PauseOutline : PlayOutline" :size="22" />
                  </n-button>
                </template>
                {{ playing ? '暂停 (Space)' : '播放 (Space)' }}
              </n-tooltip>
              <span class="video-host__time">{{ clock(currentTime) }} / {{ clock(duration) }}</span>
            </div>

            <div class="video-host__cluster video-host__cluster--center">
              <n-tooltip>
                <template #trigger>
                  <n-button
                    text
                    circle
                    :focusable="false"
                    :disabled="!hasPrevMarker"
                    aria-label="上一个标记"
                    @click="jumpMarker(-1)"
                  >
                    <span class="video-host__chev">‹</span>
                  </n-button>
                </template>
                上一个标记 ([)
              </n-tooltip>
              <n-tooltip>
                <template #trigger>
                  <n-button
                    text
                    circle
                    :focusable="false"
                    :disabled="!hasNextMarker"
                    aria-label="下一个标记"
                    @click="jumpMarker(1)"
                  >
                    <span class="video-host__chev">›</span>
                  </n-button>
                </template>
                下一个标记 (])
              </n-tooltip>
            </div>

            <div class="video-host__cluster video-host__cluster--end">
              <!-- 倍速 -->
              <n-popover
                v-model:show="ratePopoverOpen"
                trigger="click"
                placement="top"
                raw
              >
                <template #trigger>
                  <button type="button" class="video-host__rate-btn">
                    {{ playbackRate === 1 ? '倍速' : `${playbackRate}x` }}
                  </button>
                </template>
                <div class="video-rate-menu">
                  <button
                    v-for="r in PLAYBACK_RATES"
                    :key="r"
                    type="button"
                    class="video-rate-menu__item"
                    :class="{ 'video-rate-menu__item--active': playbackRate === r }"
                    @click="setPlaybackRate(r)"
                  >
                    {{ r }}x
                  </button>
                </div>
              </n-popover>

              <!-- 关键点打点 -->
              <n-popover
                v-model:show="markerPopoverOpen"
                trigger="manual"
                placement="top"
                :show-arrow="true"
                raw
                class="video-marker-popover"
                @clickoutside="onMarkerClickOutside"
              >
                <template #trigger>
                  <n-button
                    text
                    circle
                    :focusable="false"
                    aria-label="添加标记"
                    @click="openMarkerPopover"
                  >
                    <n-icon :component="FlagOutline" :size="19" />
                  </n-button>
                </template>
                <div class="video-marker-bubble">
                  <input
                    ref="markerInputRef"
                    v-model="markerDraft"
                    type="text"
                    class="video-marker-bubble__input"
                    :class="{ 'video-marker-bubble__input--error': !!markerError }"
                    placeholder="标记名称"
                    spellcheck="false"
                    autocomplete="off"
                    @keydown.enter.prevent="commitMarker"
                    @blur="onMarkerBlur"
                  />
                  <p v-if="markerError" class="video-marker-bubble__error">{{ markerError }}</p>
                </div>
              </n-popover>

              <n-tooltip v-if="markers.length > 0">
                <template #trigger>
                  <n-button
                    text
                    circle
                    :focusable="false"
                    :disabled="!nearMarker"
                    aria-label="删除当前标记"
                    @click="removeMarker"
                  >
                    <n-icon :component="TrashOutline" :size="19" />
                  </n-button>
                </template>
                删除附近标记
              </n-tooltip>

              <!-- 音量 -->
              <n-icon :component="volumeIcon" :size="19" class="video-host__vol-icon" @click="toggleMute" />
              <div class="video-host__vol">
                <n-slider
                  :value="muted ? 0 : volume"
                  :min="0"
                  :max="100"
                  :step="1"
                  :tooltip="false"
                  :show-tooltip="false"
                  aria-label="音量"
                  @update:value="onVolumeChange"
                />
              </div>

              <!-- 全屏 -->
              <n-tooltip>
                <template #trigger>
                  <n-button
                    text
                    circle
                    :focusable="false"
                    :aria-label="isFullscreen ? '退出全屏' : '全屏'"
                    @click="toggleFullscreen"
                  >
                    <n-icon :component="isFullscreen ? ContractOutline : ExpandOutline" :size="20" />
                  </n-button>
                </template>
                {{ isFullscreen ? '退出全屏 (F)' : '全屏 (F)' }}
              </n-tooltip>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import Hls from 'hls.js'
import { NButton, NIcon, NPopover, NSlider, NTooltip } from 'naive-ui'
import {
  CloseOutline,
  ContractOutline,
  ExpandOutline,
  FlagOutline,
  PauseOutline,
  PlayOutline,
  RefreshOutline,
  TrashOutline,
  VolumeHighOutline,
  VolumeLowOutline,
  VolumeMediumOutline,
  VolumeMuteOutline,
} from '@vicons/ionicons5'
import { useVideoPlayerStore } from '@/store/videoPlayer'
import {
  DeleteFileVideoMarker,
  ListFileVideoMarkers,
  PlayFileVideo,
  SaveFileVideoMarkers,
  type FileVideoMarker,
  type PlayFileVideoResp,
} from '@/api/fileVideo'
import { markCdnProxyFallback, shouldUseCdnProxyFallback } from '@/util/qiniuCdn'
import VideoMarkerBar from './VideoMarkerBar.vue'

const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const
const RESUME_PREFIX = 'onij:video-pos:'

const videoPlayer = useVideoPlayerStore()
const { opened, fileId, currentTime, duration } = storeToRefs(videoPlayer)

const videoRef = ref<HTMLVideoElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const status = ref<'loading' | 'ready' | 'processing' | 'error'>('loading')
const statusHint = ref('')
const videoTitle = ref('')
const playMode = ref<'mp4' | 'hls' | ''>('')
const markers = ref<FileVideoMarker[]>([])
const playing = ref(false)
const buffering = ref(false)
const bufferedTime = ref(0)
const volume = ref(80)
const muted = ref(false)
const unmuteVolume = ref(80)
const playbackRate = ref(1)
const ratePopoverOpen = ref(false)
const isFullscreen = ref(false)
const usingProxy = ref(shouldUseCdnProxyFallback())
const osdText = ref('')

const markerPopoverOpen = ref(false)
const markerInputRef = ref<HTMLInputElement | null>(null)
const markerDraft = ref('')
const markerError = ref('')
let markerTimeMs = 0
let skipMarkerBlur = false

let hls: Hls | null = null
let blobUrl = ''
let loadToken = 0
let lastPlayResp: PlayFileVideoResp | null = null
let networkRecoveries = 0
let mediaRecoveries = 0
let pendingResumeSec = 0
let lastSavedPosAt = 0
let osdTimer: ReturnType<typeof setTimeout> | null = null
let clickTimer: ReturnType<typeof setTimeout> | null = null

const NEAR_MS = 1000

const canSwitchRoute = computed(() => {
  if (!lastPlayResp) return false
  if (lastPlayResp.mode === 'hls') {
    return Boolean(
      lastPlayResp.directPlaylist &&
        lastPlayResp.proxyPlaylist &&
        lastPlayResp.directPlaylist !== lastPlayResp.proxyPlaylist,
    )
  }
  if (lastPlayResp.mode === 'mp4') {
    return Boolean(
      lastPlayResp.directUrl &&
        lastPlayResp.proxyUrl &&
        lastPlayResp.directUrl !== lastPlayResp.proxyUrl,
    )
  }
  return false
})

const nearMarker = computed(() => {
  const t = currentTime.value * 1000
  let best: FileVideoMarker | null = null
  let bestDiff = NEAR_MS
  for (const m of markers.value) {
    const d = Math.abs(m.time_ms - t)
    if (d <= bestDiff) {
      bestDiff = d
      best = m
    }
  }
  return best
})

const volumeIcon = computed(() => {
  if (muted.value || volume.value <= 0) return VolumeMuteOutline
  if (volume.value < 34) return VolumeLowOutline
  if (volume.value < 67) return VolumeMediumOutline
  return VolumeHighOutline
})

const MARKER_EPS_MS = 500
const sortedMarkers = computed(() =>
  [...markers.value].sort((a, b) => a.time_ms - b.time_ms),
)
const hasPrevMarker = computed(() => {
  const t = currentTime.value * 1000
  return sortedMarkers.value.some((m) => m.time_ms < t - MARKER_EPS_MS)
})
const hasNextMarker = computed(() => {
  const t = currentTime.value * 1000
  return sortedMarkers.value.some((m) => m.time_ms > t + MARKER_EPS_MS)
})

const chromeShown = ref(true)
const chromeHover = ref(false)
let hideTimer: ReturnType<typeof setTimeout> | null = null

function clearHideTimer() {
  if (!hideTimer) return
  clearTimeout(hideTimer)
  hideTimer = null
}

function scheduleChromeHide() {
  clearHideTimer()
  if (chromeHover.value || markerPopoverOpen.value || ratePopoverOpen.value || !playing.value) return
  hideTimer = setTimeout(() => {
    if (!chromeHover.value && !markerPopoverOpen.value && !ratePopoverOpen.value && playing.value) {
      chromeShown.value = false
    }
  }, 2600)
}

function revealChrome() {
  chromeShown.value = true
  scheduleChromeHide()
}

function onPanelActivity() {
  revealChrome()
}

function onPanelLeave() {
  if (playing.value && !markerPopoverOpen.value && !ratePopoverOpen.value) {
    chromeHover.value = false
    scheduleChromeHide()
  }
}

function onChromeEnter() {
  chromeHover.value = true
  chromeShown.value = true
  clearHideTimer()
}

function onChromeLeave() {
  chromeHover.value = false
  scheduleChromeHide()
}

function showOsd(text: string) {
  osdText.value = text
  if (osdTimer) clearTimeout(osdTimer)
  osdTimer = setTimeout(() => {
    osdText.value = ''
  }, 1100)
}

function readSavedPos(id: number): number {
  try {
    const raw = localStorage.getItem(`${RESUME_PREFIX}${id}`)
    const sec = Number(raw)
    return Number.isFinite(sec) && sec > 3 ? sec : 0
  } catch {
    return 0
  }
}

function savePos(id: number, sec: number, durSec: number) {
  if (!id || !Number.isFinite(sec)) return
  try {
    if (durSec > 0 && durSec - sec < 10) {
      localStorage.removeItem(`${RESUME_PREFIX}${id}`)
    } else if (sec > 3) {
      localStorage.setItem(`${RESUME_PREFIX}${id}`, String(Math.floor(sec)))
    }
  } catch {
    /* ignore */
  }
}

function jumpMarker(dir: -1 | 1) {
  const t = currentTime.value * 1000
  const list = sortedMarkers.value
  if (dir < 0) {
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].time_ms < t - MARKER_EPS_MS) {
        seekTo(list[i].time_ms / 1000)
        showOsd(list[i].label || clock(list[i].time_ms / 1000))
        return
      }
    }
    return
  }
  for (const m of list) {
    if (m.time_ms > t + MARKER_EPS_MS) {
      seekTo(m.time_ms / 1000)
      showOsd(m.label || clock(m.time_ms / 1000))
      return
    }
  }
}

function applyVolume() {
  const el = videoRef.value
  if (!el) return
  el.muted = muted.value
  el.volume = Math.min(1, Math.max(0, volume.value / 100))
  el.playbackRate = playbackRate.value
}

function setPlaybackRate(rate: number) {
  playbackRate.value = rate
  ratePopoverOpen.value = false
  const el = videoRef.value
  if (el) el.playbackRate = rate
  showOsd(`倍速 ${rate}x`)
}

function clock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00'
  const s = Math.floor(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(r).padStart(2, '0')
  if (h > 0) return `${h}:${mm}:${ss}`
  return `${mm}:${ss}`
}

function destroyMedia() {
  hls?.destroy()
  hls = null
  const el = videoRef.value
  if (el) {
    el.pause()
    el.removeAttribute('src')
    el.load()
  }
  if (blobUrl) {
    URL.revokeObjectURL(blobUrl)
    blobUrl = ''
  }
  playing.value = false
  buffering.value = false
  bufferedTime.value = 0
}

function fallbackToProxyIfPossible(preserveTimeSec: number): boolean {
  if (usingProxy.value || !canSwitchRoute.value || !lastPlayResp) return false
  usingProxy.value = true
  markCdnProxyFallback(true)
  showOsd('CDN 域名解析失败，已切反代（较慢）')
  void mountFromResp(lastPlayResp, loadToken, preserveTimeSec)
  return true
}

function toggleCdnRoute() {
  if (!lastPlayResp || !canSwitchRoute.value) return
  const resumeAt = videoRef.value?.currentTime || currentTime.value || 0
  usingProxy.value = !usingProxy.value
  markCdnProxyFallback(usingProxy.value)
  showOsd(usingProxy.value ? '已切换为反代通道' : '已切换为 CDN 直连')
  void mountFromResp(lastPlayResp, loadToken, resumeAt)
}

function attachMp4(url: string, startAtSec: number) {
  const el = videoRef.value
  if (!el) return
  pendingResumeSec = startAtSec
  buffering.value = true
  el.src = url
  applyVolume()
  void el.play().then(() => {
    playing.value = true
  }).catch(() => {
    playing.value = false
  })
}

function attachHls(src: string, startAtSec: number) {
  const el = videoRef.value
  if (!el) return
  networkRecoveries = 0
  mediaRecoveries = 0
  buffering.value = true

  if (Hls.isSupported()) {
    hls = new Hls({
      enableWorker: true,
      lowLatencyMode: false,
      startPosition: startAtSec > 0 ? startAtSec : -1,
      startFragPrefetch: true,
      maxBufferLength: 30,
      maxMaxBufferLength: 90,
      backBufferLength: 30,
      fragLoadingTimeOut: 45000,
      fragLoadingMaxRetry: 6,
      manifestLoadingMaxRetry: 3,
      levelLoadingMaxRetry: 3,
    })
    hls.loadSource(src)
    hls.attachMedia(el)
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      applyVolume()
      if (startAtSec > 3) showOsd(`继续播放 ${clock(startAtSec)}`)
      void el.play().then(() => {
        playing.value = true
      }).catch(() => {
        playing.value = false
      })
    })
    hls.on(Hls.Events.ERROR, (_e, data) => {
      if (!data) return
      // 直连 CDN 遇 DNS/网络不可达（HTTP status 0），不苦等 4 轮退避重试，立刻切反代通道
      const httpCode = data.response?.code ?? 0
      if (
        !usingProxy.value &&
        data.type === Hls.ErrorTypes.NETWORK_ERROR &&
        httpCode === 0 &&
        (data.details === Hls.ErrorDetails.FRAG_LOAD_ERROR ||
          data.details === Hls.ErrorDetails.FRAG_LOAD_TIMEOUT ||
          data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR ||
          data.details === Hls.ErrorDetails.LEVEL_LOAD_ERROR)
      ) {
        const cur = el.currentTime || startAtSec || 0
        if (fallbackToProxyIfPossible(cur)) return
      }
      if (!data.fatal) return
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
        const cur = el.currentTime || startAtSec || 0
        if (fallbackToProxyIfPossible(cur)) return
        if (networkRecoveries < 2) {
          networkRecoveries += 1
          hls?.startLoad()
          return
        }
      }
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 2) {
        mediaRecoveries += 1
        hls?.recoverMediaError()
        return
      }
      buffering.value = false
      status.value = 'error'
      statusHint.value = '视频流加载失败，请重试或切换通道'
    })
    return
  }

  if (el.canPlayType('application/vnd.apple.mpegurl')) {
    pendingResumeSec = startAtSec
    el.src = src
    applyVolume()
    void el.play().then(() => {
      playing.value = true
    }).catch(() => {
      playing.value = false
    })
  } else {
    buffering.value = false
    status.value = 'error'
    statusHint.value = '当前浏览器不支持 HLS'
  }
}

async function mountFromResp(resp: PlayFileVideoResp, token: number, startAtSec: number) {
  status.value = 'ready'
  destroyMedia()
  if (resp.duration_ms > 0) videoPlayer.setProgress(startAtSec, resp.duration_ms / 1000)
  await nextTick()
  if (token !== loadToken) return

  if (resp.mode === 'hls') {
    const playlistText = usingProxy.value
      ? (resp.proxyPlaylist || resp.directPlaylist || resp.playlist)
      : (resp.directPlaylist || resp.proxyPlaylist || resp.playlist)
    if (!playlistText) {
      status.value = 'error'
      statusHint.value = '缺少 HLS 播放列表'
      return
    }
    playMode.value = 'hls'
    const blob = new Blob([playlistText], { type: 'application/vnd.apple.mpegurl' })
    blobUrl = URL.createObjectURL(blob)
    attachHls(blobUrl, startAtSec)
    return
  }

  if (resp.mode === 'mp4') {
    const url = usingProxy.value
      ? (resp.proxyUrl || resp.directUrl || resp.url)
      : (resp.directUrl || resp.proxyUrl || resp.url)
    if (!url) {
      status.value = 'error'
      statusHint.value = '缺少播放地址'
      return
    }
    playMode.value = 'mp4'
    attachMp4(url, startAtSec)
    return
  }

  status.value = 'error'
  statusHint.value = resp.message || '缺少播放地址'
}

async function loadPlay() {
  const id = fileId.value
  if (!id) return
  const token = ++loadToken
  status.value = 'loading'
  statusHint.value = ''
  playMode.value = ''
  lastPlayResp = null
  destroyMedia()
  try {
    const resp = await PlayFileVideo(id)
    if (token !== loadToken) return
    lastPlayResp = resp
    if (resp.name) videoTitle.value = resp.name
    if (resp.mode === 'unsupported') {
      status.value = 'error'
      statusHint.value = resp.message || '暂不支持该视频格式'
      return
    }
    if (resp.mode === 'processing') {
      status.value = 'processing'
      statusHint.value = resp.message || '视频处理中，请稍后刷新'
      if (resp.duration_ms > 0) videoPlayer.setProgress(0, resp.duration_ms / 1000)
      return
    }
    const saved = readSavedPos(id)
    const maxResume = resp.duration_ms > 0 ? Math.max(0, resp.duration_ms / 1000 - 10) : saved
    const startAt = saved > 3 && saved < maxResume ? saved : 0
    await mountFromResp(resp, token, startAt)
  } catch (e) {
    if (token !== loadToken) return
    status.value = 'error'
    statusHint.value = e instanceof Error ? e.message : '加载失败'
  }
}

async function loadMarkers() {
  const id = fileId.value
  if (!id) return
  try {
    const resp = await ListFileVideoMarkers(id)
    markers.value = resp.markers ?? []
  } catch {
    markers.value = []
  }
}

function updateBuffered() {
  const el = videoRef.value
  if (!el || el.buffered.length === 0) return
  const t = el.currentTime
  let end = 0
  for (let i = 0; i < el.buffered.length; i++) {
    const s = el.buffered.start(i)
    const e = el.buffered.end(i)
    if (t >= s - 1 && t <= e + 1) {
      end = Math.max(end, e)
    }
  }
  if (end === 0) end = el.buffered.end(el.buffered.length - 1)
  bufferedTime.value = end
}

function onProgress() {
  updateBuffered()
}

function onTime() {
  const el = videoRef.value
  if (!el) return
  playing.value = !el.paused
  const d = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration.value
  videoPlayer.setProgress(el.currentTime, d)
  updateBuffered()
  const now = Date.now()
  if (now - lastSavedPosAt > 3000) {
    lastSavedPosAt = now
    savePos(fileId.value, el.currentTime, d)
  }
}

function onMeta() {
  const el = videoRef.value
  if (!el) return
  applyVolume()
  if (pendingResumeSec > 3 && Number.isFinite(el.duration) && pendingResumeSec < el.duration - 8) {
    el.currentTime = pendingResumeSec
    showOsd(`继续播放 ${clock(pendingResumeSec)}`)
  }
  pendingResumeSec = 0
  onTime()
}

function onWaiting() {
  buffering.value = true
}

function onPlaying() {
  playing.value = true
  buffering.value = false
  scheduleChromeHide()
}

function onCanPlay() {
  buffering.value = false
}

function onPause() {
  playing.value = false
  buffering.value = false
  chromeShown.value = true
  clearHideTimer()
  const el = videoRef.value
  if (el) savePos(fileId.value, el.currentTime, duration.value)
}

function onEnded() {
  playing.value = false
  buffering.value = false
  chromeShown.value = true
  savePos(fileId.value, duration.value, duration.value)
}

function onVideoError() {
  if (playMode.value !== 'mp4') return
  const cur = videoRef.value?.currentTime || currentTime.value || 0
  if (fallbackToProxyIfPossible(cur)) return
  buffering.value = false
  status.value = 'error'
  statusHint.value = 'MP4 播放失败，请重试或切换通道'
}

function onVideoClick() {
  if (clickTimer) {
    clearTimeout(clickTimer)
    clickTimer = null
    return
  }
  clickTimer = setTimeout(() => {
    clickTimer = null
    togglePlay()
  }, 190)
}

function onVolumeChange(v: number | number[]) {
  const n = Math.round(Array.isArray(v) ? v[0] : v)
  volume.value = n
  muted.value = n <= 0
  if (n > 0) unmuteVolume.value = n
  applyVolume()
}

function onVolumeFromEl() {
  const el = videoRef.value
  if (!el) return
  muted.value = el.muted || el.volume <= 0
  if (!el.muted) volume.value = Math.round(el.volume * 100)
}

function toggleMute() {
  if (muted.value || volume.value <= 0) {
    muted.value = false
    volume.value = unmuteVolume.value > 0 ? unmuteVolume.value : 80
    showOsd(`音量 ${volume.value}%`)
  } else {
    unmuteVolume.value = volume.value
    muted.value = true
    showOsd('已静音')
  }
  applyVolume()
}

async function toggleFullscreen() {
  const el = panelRef.value
  if (!el) return
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen()
    } else {
      await el.requestFullscreen()
    }
  } catch {
    /* ignore */
  }
}

function onFullscreenChange() {
  isFullscreen.value = document.fullscreenElement === panelRef.value
  revealChrome()
}

function togglePlay() {
  const el = videoRef.value
  if (!el || status.value !== 'ready') return
  if (el.paused) {
    void el.play().then(() => {
      playing.value = true
      scheduleChromeHide()
    }).catch(() => {})
  } else {
    el.pause()
    playing.value = false
  }
}

function seekTo(timeSec: number) {
  const el = videoRef.value
  const maxD = el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration.value
  const t = Math.max(0, maxD > 0 ? Math.min(timeSec, maxD) : timeSec)
  if (el && Number.isFinite(el.duration) && el.duration > 0) {
    el.currentTime = t
  }
  videoPlayer.setProgress(t, maxD)
  savePos(fileId.value, t, maxD)
  revealChrome()
}

async function openMarkerPopover() {
  markerTimeMs = Math.round(currentTime.value * 1000)
  markerDraft.value = clock(currentTime.value)
  markerError.value = ''
  markerPopoverOpen.value = true
  await nextTick()
  markerInputRef.value?.focus()
  markerInputRef.value?.select()
}

function commitMarker(): boolean {
  const label = markerDraft.value.trim()
  if (!label) {
    markerError.value = '请输入标记名称'
    return false
  }
  markerError.value = ''
  skipMarkerBlur = true
  markerPopoverOpen.value = false
  void saveNewMarker(label)
  return true
}

function onMarkerBlur() {
  if (skipMarkerBlur) {
    skipMarkerBlur = false
    return
  }
  if (!commitMarker()) markerPopoverOpen.value = true
}

function onMarkerClickOutside() {
  skipMarkerBlur = true
  if (!commitMarker()) markerPopoverOpen.value = true
}

async function saveNewMarker(label: string) {
  const id = fileId.value
  if (!id) return
  try {
    const resp = await SaveFileVideoMarkers(id, [{ time_ms: markerTimeMs, label }])
    markers.value = resp.markers ?? []
    showOsd('已添加标记')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '保存失败')
  }
}

async function removeMarker() {
  const m = nearMarker.value
  if (!m) return
  try {
    await DeleteFileVideoMarker(m.id)
    markers.value = markers.value.filter((x) => x.id !== m.id)
    showOsd('已删除标记')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '删除失败')
  }
}

function onClose() {
  const el = videoRef.value
  if (el && fileId.value) savePos(fileId.value, el.currentTime, duration.value)
  loadToken++
  if (document.fullscreenElement) {
    void document.exitFullscreen()
  }
  destroyMedia()
  videoPlayer.close()
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  )
}

function onKey(e: KeyboardEvent) {
  if (!opened.value) return
  if (e.key === 'Escape') {
    if (markerPopoverOpen.value) {
      markerPopoverOpen.value = false
      return
    }
    if (ratePopoverOpen.value) {
      ratePopoverOpen.value = false
      return
    }
    if (document.fullscreenElement) return
    onClose()
    return
  }
  if (isTypingTarget(e.target)) return

  if (e.key === ' ' || e.key.toLowerCase() === 'k') {
    e.preventDefault()
    togglePlay()
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault()
    seekTo(currentTime.value - 5)
    showOsd('-5s')
  } else if (e.key === 'ArrowRight') {
    e.preventDefault()
    seekTo(currentTime.value + 5)
    showOsd('+5s')
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    const next = Math.min(100, (muted.value ? 0 : volume.value) + 5)
    onVolumeChange(next)
    showOsd(`音量 ${next}%`)
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    const next = Math.max(0, (muted.value ? 0 : volume.value) - 5)
    onVolumeChange(next)
    showOsd(next === 0 ? '已静音' : `音量 ${next}%`)
  } else if (e.key.toLowerCase() === 'f') {
    e.preventDefault()
    void toggleFullscreen()
  } else if (e.key.toLowerCase() === 'm') {
    e.preventDefault()
    toggleMute()
  } else if (e.key === '[') {
    e.preventDefault()
    jumpMarker(-1)
  } else if (e.key === ']') {
    e.preventDefault()
    jumpMarker(1)
  }
}

watch(
  () => [opened.value, fileId.value] as const,
  ([on, id]) => {
    if (!on || !id) {
      loadToken++
      destroyMedia()
      markers.value = []
      videoTitle.value = ''
      lastPlayResp = null
      status.value = 'loading'
      markerPopoverOpen.value = false
      ratePopoverOpen.value = false
      return
    }
    usingProxy.value = shouldUseCdnProxyFallback()
    playbackRate.value = 1
    chromeShown.value = true
    void loadPlay()
    void loadMarkers()
  },
  { immediate: true, flush: 'post' },
)

watch(opened, (on) => {
  if (on) {
    window.addEventListener('keydown', onKey)
    document.addEventListener('fullscreenchange', onFullscreenChange)
  } else {
    window.removeEventListener('keydown', onKey)
    document.removeEventListener('fullscreenchange', onFullscreenChange)
    clearHideTimer()
  }
})

watch([markerPopoverOpen, ratePopoverOpen], ([mOpen, rOpen]) => {
  if (mOpen || rOpen) {
    chromeShown.value = true
    clearHideTimer()
  } else {
    scheduleChromeHide()
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  clearHideTimer()
  if (osdTimer) clearTimeout(osdTimer)
  if (clickTimer) clearTimeout(clickTimer)
  destroyMedia()
})
</script>

<style scoped>
.video-host {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: rgb(5 8 15 / 0.88);
  backdrop-filter: blur(10px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}

.video-host__panel {
  position: relative;
  width: min(1140px, 100%);
  border-radius: 0.9rem;
  overflow: hidden;
  background: #000;
  box-shadow: 0 24px 64px rgb(0 0 0 / 0.65);
  border: 1px solid rgb(255 255 255 / 0.1);
}

.video-host__panel--chrome-hidden {
  cursor: none;
}

.video-host__panel:fullscreen {
  width: 100%;
  height: 100%;
  border-radius: 0;
  border: 0;
}

.video-host__stage {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: min(82vh, 760px);
  background: #000;
  display: flex;
  align-items: center;
  justify-content: center;
}

.video-host__panel:fullscreen .video-host__stage {
  height: 100%;
  max-height: none;
  aspect-ratio: auto;
}

.video-host__el {
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: #000;
}

.video-host__topbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 6;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.75rem 1rem 1.4rem;
  background: linear-gradient(rgb(0 0 0 / 0.76), transparent);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.22s ease;
}

.video-host__topbar--shown {
  opacity: 1;
  pointer-events: auto;
}

.video-host__title-wrap {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}

.video-host__title {
  color: #fff;
  font-size: 0.95rem;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-shadow: 0 1px 4px rgb(0 0 0 / 0.6);
}

.video-host__route-pill,
.video-host__mode-pill {
  flex-shrink: 0;
  padding: 0.12rem 0.5rem;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.video-host__route-pill {
  border: 1px solid rgb(255 255 255 / 0.22);
  background: rgb(255 255 255 / 0.12);
  color: rgb(226 232 240);
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.video-host__route-pill:hover {
  background: rgb(0 174 236 / 0.45);
  border-color: rgb(0 174 236 / 0.8);
  color: #fff;
}

.video-host__mode-pill {
  background: rgb(0 174 236 / 0.28);
  color: #7dd3fc;
}

.video-host__close {
  flex-shrink: 0;
  width: 2rem;
  height: 2rem;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 999px;
  background: rgb(255 255 255 / 0.14);
  color: #fff;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.video-host__close:hover {
  background: rgb(255 255 255 / 0.28);
}

.video-host__hint {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 2rem;
  color: rgb(229 231 235);
  font-size: 0.92rem;
  text-align: center;
}

.video-host__hint-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.video-host__buffering {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  z-index: 4;
}

.video-host__spinner {
  width: 2.4rem;
  height: 2.4rem;
  border: 3px solid rgb(255 255 255 / 0.22);
  border-top-color: #00aeec;
  border-radius: 999px;
  animation: videoSpin 0.75s linear infinite;
}

@keyframes videoSpin {
  to {
    transform: rotate(360deg);
  }
}

.video-host__center-play {
  position: absolute;
  z-index: 4;
  width: 4.25rem;
  height: 4.25rem;
  display: flex;
  align-items: center;
  justify-content: center;
  padding-left: 4px;
  border: 1px solid rgb(255 255 255 / 0.22);
  border-radius: 999px;
  background: rgb(15 23 42 / 0.62);
  backdrop-filter: blur(8px);
  color: #fff;
  cursor: pointer;
  transition: transform 0.16s ease, background-color 0.16s ease;
}

.video-host__center-play:hover {
  transform: scale(1.08);
  background: rgb(0 174 236 / 0.88);
  border-color: transparent;
}

.video-host__osd {
  position: absolute;
  top: 4.2rem;
  left: 50%;
  transform: translateX(-50%);
  z-index: 7;
  padding: 0.35rem 0.9rem;
  border-radius: 999px;
  background: rgb(15 23 42 / 0.82);
  backdrop-filter: blur(8px);
  border: 1px solid rgb(255 255 255 / 0.14);
  color: #fff;
  font-size: 0.82rem;
  font-weight: 500;
  pointer-events: none;
  white-space: nowrap;
}

.osd-fade-enter-active,
.osd-fade-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.osd-fade-enter-from,
.osd-fade-leave-to {
  opacity: 0;
  transform: translate(-50%, -4px);
}

.video-host__footer {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 6;
  padding: 1.4rem 1rem 0.7rem;
  background: linear-gradient(transparent, rgb(0 0 0 / 0.84));
  color: #fff;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.22s ease;
}

.video-host__footer--shown {
  opacity: 1;
  pointer-events: auto;
}

.video-host__row {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 0.35rem;
  color: #fff;
}

.video-host__cluster {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  min-width: 0;
}

.video-host__cluster--center {
  justify-content: center;
}

.video-host__cluster--end {
  justify-content: flex-end;
}

.video-host__row :deep(.n-button),
.video-host__row :deep(.n-icon) {
  color: #fff;
}

.video-host__row :deep(.n-button.n-button--disabled) {
  opacity: 0.32;
}

.video-host__time {
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
  color: rgb(229 231 235);
}

.video-host__chev {
  font-size: 1.55rem;
  line-height: 1;
  font-weight: 600;
}

.video-host__rate-btn {
  padding: 0.15rem 0.45rem;
  border: 0;
  border-radius: 0.35rem;
  background: transparent;
  color: rgb(229 231 235);
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.video-host__rate-btn:hover {
  background: rgb(255 255 255 / 0.16);
  color: #fff;
}

.video-rate-menu {
  display: flex;
  flex-direction: column;
  padding: 0.3rem;
  border-radius: 0.55rem;
  background: rgb(15 23 42 / 0.94);
  backdrop-filter: blur(10px);
  border: 1px solid rgb(255 255 255 / 0.14);
  box-shadow: 0 10px 28px rgb(0 0 0 / 0.45);
}

.video-rate-menu__item {
  min-width: 3.8rem;
  padding: 0.35rem 0.6rem;
  border: 0;
  border-radius: 0.35rem;
  background: transparent;
  color: rgb(229 231 235);
  font-size: 0.8rem;
  cursor: pointer;
  text-align: center;
}

.video-rate-menu__item:hover {
  background: rgb(255 255 255 / 0.12);
}

.video-rate-menu__item--active {
  color: #00aeec;
  font-weight: 700;
}

.video-host__vol-icon {
  cursor: pointer;
  flex-shrink: 0;
}

.video-host__vol {
  width: 4.4rem;
  flex-shrink: 0;
}

@media (max-width: 640px) {
  .video-host {
    padding: 0.4rem;
  }
  .video-host__vol {
    display: none;
  }
  .video-host__time {
    font-size: 0.74rem;
  }
}

.video-marker-bubble {
  padding: 0.125rem;
}

.video-marker-bubble__input {
  box-sizing: border-box;
  display: block;
  width: min(72vw, 16rem);
  height: 2rem;
  padding: 0 0.875rem;
  border: 1px solid rgb(229 231 235);
  border-radius: 9999px;
  background: #fff;
  box-shadow:
    0 4px 14px rgb(0 0 0 / 0.08),
    0 1px 3px rgb(0 0 0 / 0.06);
  font-size: 0.8125rem;
  line-height: 1.25rem;
  color: rgb(31 41 55);
  outline: none;
}

.video-marker-bubble__input::placeholder {
  color: rgb(156 163 175);
}

.video-marker-bubble__input:focus {
  border-color: #00aeec;
  box-shadow:
    0 4px 14px rgb(0 174 236 / 0.15),
    0 0 0 2px rgb(0 174 236 / 0.24);
}

.video-marker-bubble__input--error {
  border-color: rgb(248 113 113);
}

.video-marker-bubble__error {
  margin: 0.375rem 0.875rem 0.125rem;
  font-size: 0.6875rem;
  line-height: 1.3;
  color: rgb(239 68 68);
}
</style>
