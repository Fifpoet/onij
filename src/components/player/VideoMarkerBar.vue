<template>
  <div
    class="marker-bar"
    :class="{ 'marker-bar--active': hovering || dragging }"
    @mouseleave="onLeave"
  >
    <div
      v-if="hovering || dragging"
      class="marker-bar__flyout"
      :style="{ left: `${zoomLeft}px` }"
      @mousemove.stop
    >
      <div v-if="zoomMarkers.length" class="marker-bar__chips">
        <button
          v-for="m in zoomMarkers"
          :key="`c-${m.id}`"
          type="button"
          class="marker-bar__chip"
          :title="chipTitle(m)"
          @click.stop="emit('seek', m.time_ms / 1000)"
        >
          {{ chipLabel(m) }}
        </button>
      </div>
      <div v-if="zoomMarkers.length" class="marker-bar__zoom" @click.stop="onClickZoom">
        <div class="marker-bar__zoom-fill" :style="{ width: `${zoomPlayedPct}%` }" />
        <div
          v-for="m in zoomMarkers"
          :key="`z-${m.id}`"
          class="marker-bar__zoom-tick"
          :style="{ left: `${zoomTickPct(m.time_ms)}%` }"
          @click.stop="emit('seek', m.time_ms / 1000)"
        />
        <div class="marker-bar__zoom-cursor" :style="{ left: `${zoomCursorPct}%` }" />
        <div class="marker-bar__zoom-label">{{ formatClock(hoverTime) }}</div>
      </div>
      <div v-else class="marker-bar__time-pill">
        {{ formatClock(hoverTime) }}
      </div>
    </div>

    <div
      ref="trackRef"
      class="marker-bar__track"
      @mousemove="onMove"
      @pointerdown="onPointerDown"
    >
      <div class="marker-bar__rail">
        <div class="marker-bar__buffered" :style="{ width: `${bufferedPct}%` }" />
        <div class="marker-bar__fill" :style="{ width: `${displayPct}%` }" />
      </div>
      <div
        v-for="m in markers"
        :key="m.id"
        class="marker-bar__tick"
        :style="{ left: `${timePct(m.time_ms)}%` }"
        :title="chipTitle(m)"
        @pointerdown.stop
        @click.stop="emit('seek', m.time_ms / 1000)"
      />
      <div class="marker-bar__head" :style="{ left: `${displayPct}%` }" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import type { FileVideoMarker } from '@/api/fileVideo'

const props = defineProps<{
  duration: number
  currentTime: number
  bufferedTime?: number
  markers: FileVideoMarker[]
}>()

const emit = defineEmits<{
  seek: [timeSec: number]
}>()

const trackRef = ref<HTMLElement | null>(null)
const hovering = ref(false)
const dragging = ref(false)
const hoverRatio = ref(0)
const dragRatio = ref(0)

const dur = computed(() => (props.duration > 0 ? props.duration : 1))
const playedPct = computed(() => Math.min(100, Math.max(0, (props.currentTime / dur.value) * 100)))
const displayPct = computed(() => (dragging.value ? dragRatio.value * 100 : playedPct.value))
const bufferedPct = computed(() =>
  Math.min(100, Math.max(0, ((props.bufferedTime ?? 0) / dur.value) * 100)),
)
const activeRatio = computed(() => (dragging.value ? dragRatio.value : hoverRatio.value))
const hoverTime = computed(() => activeRatio.value * dur.value)

const ZOOM_WINDOW_SEC = 40
const ZOOM_WIDTH = 340

const zoomWindow = computed(() => {
  const half = Math.max(8, Math.min(ZOOM_WINDOW_SEC / 2, dur.value * 0.05))
  const t = hoverTime.value
  let start = t - half
  let end = t + half
  if (start < 0) {
    end = Math.min(dur.value, end - start)
    start = 0
  }
  if (end > dur.value) {
    start = Math.max(0, start - (end - dur.value))
    end = dur.value
  }
  return { start, end }
})

const zoomMarkers = computed(() =>
  props.markers.filter((m) => {
    const t = m.time_ms / 1000
    return t >= zoomWindow.value.start && t <= zoomWindow.value.end
  }),
)

const zoomLeft = computed(() => {
  const el = trackRef.value
  const w = el?.clientWidth ?? 0
  const boxWidth = zoomMarkers.value.length ? ZOOM_WIDTH : 68
  const x = activeRatio.value * w
  return Math.min(Math.max(x - boxWidth / 2, 0), Math.max(0, w - boxWidth))
})

const zoomPlayedPct = computed(() => {
  const { start, end } = zoomWindow.value
  const span = Math.max(0.001, end - start)
  return Math.min(100, Math.max(0, ((props.currentTime - start) / span) * 100))
})

const zoomCursorPct = computed(() => {
  const { start, end } = zoomWindow.value
  const span = Math.max(0.001, end - start)
  return Math.min(100, Math.max(0, ((hoverTime.value - start) / span) * 100))
})

function timePct(timeMs: number): number {
  return Math.min(100, Math.max(0, (timeMs / 1000 / dur.value) * 100))
}

function zoomTickPct(timeMs: number): number {
  const { start, end } = zoomWindow.value
  const span = Math.max(0.001, end - start)
  return Math.min(100, Math.max(0, ((timeMs / 1000 - start) / span) * 100))
}

function ratioFromClientX(clientX: number): number {
  const el = trackRef.value
  if (!el) return 0
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0) return 0
  return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
}

function onMove(e: MouseEvent) {
  hovering.value = true
  hoverRatio.value = ratioFromClientX(e.clientX)
}

function onLeave() {
  if (!dragging.value) hovering.value = false
}

function onWindowPointerMove(e: PointerEvent) {
  if (!dragging.value) return
  const r = ratioFromClientX(e.clientX)
  dragRatio.value = r
  hoverRatio.value = r
}

function onWindowPointerUp(e: PointerEvent) {
  if (!dragging.value) return
  const r = ratioFromClientX(e.clientX)
  dragging.value = false
  hovering.value = false
  cleanupDragListeners()
  emit('seek', r * dur.value)
}

function cleanupDragListeners() {
  window.removeEventListener('pointermove', onWindowPointerMove)
  window.removeEventListener('pointerup', onWindowPointerUp)
  window.removeEventListener('pointercancel', onWindowPointerUp)
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0) return
  e.preventDefault()
  const r = ratioFromClientX(e.clientX)
  dragging.value = true
  hovering.value = true
  dragRatio.value = r
  hoverRatio.value = r
  window.addEventListener('pointermove', onWindowPointerMove)
  window.addEventListener('pointerup', onWindowPointerUp)
  window.addEventListener('pointercancel', onWindowPointerUp)
}

function onClickZoom(e: MouseEvent) {
  const el = e.currentTarget as HTMLElement | null
  if (!el) return
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0) return
  const local = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
  const { start, end } = zoomWindow.value
  emit('seek', start + local * (end - start))
}

function formatClock(sec: number): string {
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

function chipLabel(m: FileVideoMarker): string {
  const t = formatClock(m.time_ms / 1000)
  const name = m.label?.trim()
  if (!name || name === t) return t
  return name
}

function chipTitle(m: FileVideoMarker): string {
  return `${formatClock(m.time_ms / 1000)} ${m.label || ''}`.trim()
}

onBeforeUnmount(() => {
  cleanupDragListeners()
})

defineExpose({ formatClock })
</script>

<style scoped>
.marker-bar {
  position: relative;
  width: 100%;
  padding: 0.45rem 0 0.25rem;
  user-select: none;
  touch-action: none;
}

.marker-bar__track {
  position: relative;
  height: 18px;
  display: flex;
  align-items: center;
  cursor: pointer;
}

.marker-bar__rail {
  position: relative;
  width: 100%;
  height: 4px;
  border-radius: 999px;
  background: rgb(255 255 255 / 0.24);
  overflow: hidden;
  transition: height 0.14s ease;
}

.marker-bar--active .marker-bar__rail {
  height: 6px;
}

.marker-bar__buffered {
  position: absolute;
  inset: 0 auto 0 0;
  background: rgb(255 255 255 / 0.42);
  pointer-events: none;
  transition: width 0.2s linear;
}

.marker-bar__fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: #00aeec;
  border-radius: 999px;
  pointer-events: none;
}

.marker-bar__tick {
  position: absolute;
  top: 50%;
  width: 4px;
  height: 10px;
  background: #22c55e;
  border-radius: 2px;
  transform: translate(-50%, -50%);
  z-index: 2;
  transition: height 0.14s ease;
}

.marker-bar--active .marker-bar__tick {
  height: 13px;
}

.marker-bar__head {
  position: absolute;
  top: 50%;
  width: 12px;
  height: 12px;
  background: #fff;
  border: 2px solid #00aeec;
  border-radius: 999px;
  box-shadow: 0 0 8px rgb(0 174 236 / 0.7);
  transform: translate(-50%, -50%) scale(0);
  pointer-events: none;
  z-index: 3;
  transition: transform 0.14s ease;
}

.marker-bar--active .marker-bar__head {
  transform: translate(-50%, -50%) scale(1);
}

.marker-bar__flyout {
  position: absolute;
  bottom: calc(100% + 4px);
  z-index: 5;
  display: flex;
  flex-direction: column;
  gap: 6px;
  pointer-events: auto;
}

.marker-bar__time-pill {
  padding: 0.2rem 0.55rem;
  border-radius: 0.4rem;
  background: rgb(15 23 42 / 0.88);
  backdrop-filter: blur(8px);
  border: 1px solid rgb(255 255 255 / 0.14);
  color: #fff;
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  text-align: center;
  white-space: nowrap;
  pointer-events: none;
}

.marker-bar__chips {
  display: flex;
  flex-wrap: nowrap;
  gap: 4px;
  overflow-x: auto;
  max-width: 340px;
  padding-bottom: 2px;
}

.marker-bar__chip {
  flex: 0 0 auto;
  max-width: 8rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  border: 1px solid rgb(255 255 255 / 0.12);
  border-radius: 9999px;
  padding: 0.2rem 0.6rem;
  background: rgb(15 23 42 / 0.88);
  backdrop-filter: blur(8px);
  color: #fff;
  font-size: 0.72rem;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.marker-bar__chip:hover {
  background: #00aeec;
}

.marker-bar__zoom {
  position: relative;
  width: 340px;
  height: 40px;
  background: rgb(15 23 42 / 0.92);
  backdrop-filter: blur(8px);
  border: 1px solid rgb(255 255 255 / 0.18);
  border-radius: 8px;
  box-shadow: 0 10px 28px rgb(0 0 0 / 0.45);
  cursor: pointer;
}

.marker-bar__zoom-fill {
  position: absolute;
  inset: 16px auto 16px 0;
  height: 8px;
  background: rgb(0 174 236 / 0.45);
  pointer-events: none;
}

.marker-bar__zoom-tick {
  position: absolute;
  top: 4px;
  width: 4px;
  height: 32px;
  background: #22c55e;
  border-radius: 2px;
  transform: translateX(-50%);
}

.marker-bar__zoom-cursor {
  position: absolute;
  top: 0;
  width: 2px;
  height: 100%;
  background: #fff;
  transform: translateX(-50%);
  pointer-events: none;
}

.marker-bar__zoom-label {
  position: absolute;
  right: 8px;
  top: 3px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: rgb(229 231 235);
  pointer-events: none;
}
</style>
