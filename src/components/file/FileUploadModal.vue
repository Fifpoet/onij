<template>
  <n-modal
    :show="show"
    preset="card"
    title="上传文件"
    style="width: 620px; max-width: calc(100vw - 2rem);"
    :z-index="1000"
    :mask-closable="!loading"
    :closable="!loading"
    transform-origin="center"
    @update:show="handleModalShow"
  >
    <div class="up-modal">
      <div
        class="up-dropzone"
        :class="{ 'up-dropzone--active': dropActive, 'up-dropzone--disabled': loading }"
        @dragover.prevent="dropActive = !loading"
        @dragleave.prevent="dropActive = false"
        @drop.prevent="onDrop"
        @click="openPicker"
      >
        <input
          ref="fileInputRef"
          type="file"
          multiple
          class="sr-only"
          @change="onInputChange"
        >
        <n-icon :component="CloudUploadOutline" :size="36" class="up-dropzone__icon" />
        <p class="up-dropzone__title">点击选择文件，或直接拖入此处</p>
        <p class="up-dropzone__hint">大文件（≥16 MB）自动启用 4 MB 并行分片 + 断点续传与失败重试</p>
      </div>

      <div v-if="uploadFileList.length > 0" class="up-list">
        <div
          v-for="item in uploadFileList"
          :key="item.uid"
          class="up-item"
          :class="{
            'up-item--done': item.state === 'done',
            'up-item--error': item.state === 'error',
          }"
        >
          <div class="up-item__head">
            <div class="up-item__name-wrap">
              <span class="up-item__name" :title="item.file.name">{{ item.file.name }}</span>
              <span class="up-item__size">{{ formatFileSize(item.file.size) }}</span>
            </div>
            <div class="up-item__status">
              <span v-if="item.state === 'done'" class="up-badge up-badge--ok">已完成</span>
              <span v-else-if="item.state === 'uploading'" class="up-badge up-badge--run">
                {{ item.percent }}%
                <template v-if="item.speedText"> · {{ item.speedText }}</template>
                <template v-if="item.etaText"> · 剩余 {{ item.etaText }}</template>
              </span>
              <span v-else-if="item.state === 'error'" class="up-badge up-badge--err">失败</span>
              <button
                v-if="!loading && item.state !== 'done'"
                type="button"
                class="up-remove"
                aria-label="移除"
                @click="removeItem(item.uid)"
              >
                ×
              </button>
            </div>
          </div>

          <div v-if="item.state === 'uploading' || item.state === 'done'" class="up-bar">
            <div class="up-bar__fill" :style="{ width: `${item.percent}%` }" />
          </div>

          <p v-if="item.resumedHint && item.state === 'uploading'" class="up-item__hint">
            {{ item.resumedHint }}
          </p>
          <p v-if="item.errorMsg" class="up-item__error">{{ item.errorMsg }}</p>

          <div v-if="!loading && item.state !== 'done'" class="up-item__fields">
            <n-input
              v-model:value="item.customName"
              :placeholder="item.file.name"
              size="small"
              class="up-item__field"
            >
              <template #prefix>
                <span class="up-item__prefix">名称</span>
              </template>
            </n-input>
            <n-date-picker
              v-model:value="item.customDate"
              type="datetime"
              placeholder="拍摄/创建时间"
              size="small"
              class="up-item__field"
              clearable
            />
          </div>
        </div>
      </div>

      <div class="up-footer">
        <span class="up-footer__meta">
          <template v-if="uploadFileList.length > 0">
            共 {{ uploadFileList.length }} 个文件 · {{ formatFileSize(totalBytes) }}
          </template>
        </span>
        <div class="up-footer__actions">
          <n-button v-if="loading" type="warning" quaternary size="small" @click="abortUpload">
            暂停 / 取消
          </n-button>
          <n-button v-else size="small" quaternary :disabled="uploadFileList.length === 0" @click="handleReset">
            清空
          </n-button>
          <n-button v-if="!loading" size="small" @click="handleClose">关闭</n-button>
          <n-button
            type="primary"
            size="small"
            :loading="loading"
            :disabled="pendingCount === 0"
            @click="handleUpload"
          >
            {{ uploadButtonLabel }}
          </n-button>
        </div>
      </div>
    </div>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NButton, NDatePicker, NIcon, NInput, NModal, useMessage } from 'naive-ui'
import { CloudUploadOutline } from '@vicons/ionicons5'
import { UploadFile } from '@/api'
import { getFileTypeFromFile, uploadToQiniu } from '@/util/qiniu'
import { formatFileSize } from '@/util'
import { buildExifPayload, readFileOriginAt } from '@/util/exif'

type UploadItem = {
  uid: string
  file: File
  customName: string
  customDate: number | null
  state: 'pending' | 'uploading' | 'done' | 'error'
  percent: number
  speedText: string
  etaText: string
  resumedHint: string
  errorMsg: string
}

const props = defineProps<{
  show: boolean
  parentId: number
  folderPath?: string[]
  initialFiles?: File[]
}>()

const emit = defineEmits<{
  'update:show': [value: boolean]
  uploaded: []
}>()

const message = useMessage()
const fileInputRef = ref<HTMLInputElement | null>(null)
const dropActive = ref(false)
const loading = ref(false)
const uploadFileList = ref<UploadItem[]>([])
let abortController: AbortController | null = null
let uidSeq = 0

const totalBytes = computed(() =>
  uploadFileList.value.reduce((acc, item) => acc + item.file.size, 0),
)

const pendingCount = computed(() =>
  uploadFileList.value.filter((item) => item.state === 'pending' || item.state === 'error').length,
)

const overallPercent = computed(() => {
  if (!uploadFileList.value.length) return 0
  const sum = uploadFileList.value.reduce((acc, f) => acc + f.percent, 0)
  return Math.round(sum / uploadFileList.value.length)
})

const uploadButtonLabel = computed(() => {
  if (loading.value) {
    return overallPercent.value > 0 ? `上传中 ${overallPercent.value}%` : '准备中…'
  }
  const hasFailed = uploadFileList.value.some((f) => f.state === 'error')
  return hasFailed ? '重试失败项' : '开始上传'
})

function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return ''
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`
  return `${Math.round(bps / 1024)} KB/s`
}

function formatEta(remainBytes: number, bps: number): string {
  if (!Number.isFinite(bps) || bps <= 1024 || remainBytes <= 0) return ''
  const sec = Math.ceil(remainBytes / bps)
  if (sec < 60) return `${sec}s`
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}m${String(s).padStart(2, '0')}s`
}

async function appendFiles(files: File[]) {
  for (const file of files) {
    const uid = `u-${++uidSeq}-${file.size}-${file.lastModified}`
    let customDate: number | null = file.lastModified > 0 ? file.lastModified : null
    // 仅图片读 EXIF；视频/压缩包直接用文件修改时间，避免大文件卡顿
    if (file.type.startsWith('image/')) {
      try {
        const origin = await readFileOriginAt(file)
        if (origin) customDate = origin.sec * 1000
      } catch {
        /* ignore */
      }
    }
    uploadFileList.value.push({
      uid,
      file,
      customName: '',
      customDate,
      state: 'pending',
      percent: 0,
      speedText: '',
      etaText: '',
      resumedHint: '',
      errorMsg: '',
    })
  }
}

watch(
  () => [props.show, props.initialFiles] as const,
  ([visible, incoming]) => {
    if (visible && incoming?.length) {
      void appendFiles(incoming)
    }
  },
)

function openPicker() {
  if (loading.value) return
  fileInputRef.value?.click()
}

function onInputChange(e: Event) {
  const input = e.target as HTMLInputElement
  const files = input.files ? Array.from(input.files) : []
  input.value = ''
  if (files.length) void appendFiles(files)
}

function onDrop(e: DragEvent) {
  dropActive.value = false
  if (loading.value) return
  const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : []
  if (files.length) void appendFiles(files)
}

function removeItem(uid: string) {
  uploadFileList.value = uploadFileList.value.filter((f) => f.uid !== uid)
}

function abortUpload() {
  abortController?.abort()
}

async function handleUpload() {
  if (pendingCount.value === 0 || loading.value) return
  loading.value = true
  abortController = new AbortController()
  let anySuccess = false
  let aborted = false

  try {
    for (const item of uploadFileList.value) {
      if (item.state === 'done') continue
      item.state = 'uploading'
      item.errorMsg = ''
      item.speedText = ''
      item.etaText = ''
      item.resumedHint = ''

      try {
        const result = await uploadToQiniu(
          item.file,
          props.folderPath ?? [],
          (percent, detail) => {
            item.percent = percent
            if (detail) {
              item.speedText = formatSpeed(detail.speedBps)
              item.etaText = formatEta(detail.total - detail.loaded, detail.speedBps)
              if (detail.resumedBlocks && detail.totalBlocks) {
                item.resumedHint = `断点续传：已跳过 ${detail.resumedBlocks}/${detail.totalBlocks} 个已传分片`
              }
            }
          },
          { signal: abortController.signal },
        )

        const originAt = item.customDate
          ? Math.floor(item.customDate / 1000)
          : item.file.lastModified > 0
            ? Math.floor(item.file.lastModified / 1000)
            : 0
        const exif = buildExifPayload(originAt)

        const response = await UploadFile({
          parent_id: props.parentId,
          files: [
            {
              filename: item.customName.trim() || item.file.name,
              store_key: result.key,
              hash: result.hash,
              size: item.file.size,
              format: getFileTypeFromFile(item.file),
              exif,
            },
          ],
        })

        if (!response.file_ids?.length) {
          throw new Error(response.message || '写入文件记录失败')
        }
        item.percent = 100
        item.state = 'done'
        item.speedText = ''
        item.etaText = ''
        anySuccess = true
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          item.state = 'pending'
          item.speedText = ''
          item.etaText = ''
          aborted = true
          break
        }
        item.state = 'error'
        item.speedText = ''
        item.etaText = ''
        item.errorMsg = err instanceof Error ? err.message : '上传失败'
      }
    }

    if (aborted) {
      message.info('已暂停上传，再次上传同一文件将自动续传已完成的分片')
      if (anySuccess) emit('uploaded')
      return
    }

    const failed = uploadFileList.value.filter((f) => f.state === 'error').length
    if (failed === 0) {
      message.success('上传成功')
      emit('uploaded')
      handleClose()
    } else {
      message.warning(`已完成 ${uploadFileList.value.length - failed} 个，${failed} 个失败（可点重试续传）`)
      if (anySuccess) emit('uploaded')
    }
  } finally {
    loading.value = false
    abortController = null
  }
}

function handleReset() {
  if (loading.value) return
  uploadFileList.value = []
}

function handleModalShow(val: boolean) {
  if (!val && loading.value) return
  if (!val) handleClose()
}

function handleClose() {
  if (loading.value) return
  emit('update:show', false)
  uploadFileList.value = []
}
</script>

<style scoped>
.up-modal {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.up-dropzone {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 1.75rem 1.25rem;
  border: 1.5px dashed rgb(203 213 225);
  border-radius: 0.85rem;
  background: rgb(248 250 252);
  cursor: pointer;
  text-align: center;
  transition: border-color 0.16s ease, background-color 0.16s ease;
}

.up-dropzone:hover,
.up-dropzone--active {
  border-color: #00aeec;
  background: rgb(240 249 255);
}

.up-dropzone--disabled {
  opacity: 0.6;
  pointer-events: none;
}

.dark .up-dropzone {
  border-color: rgb(75 85 99);
  background: rgb(31 41 55 / 0.7);
}

.dark .up-dropzone:hover,
.dark .up-dropzone--active {
  border-color: #00aeec;
  background: rgb(12 74 110 / 0.28);
}

.up-dropzone__icon {
  color: #00aeec;
  margin-bottom: 0.45rem;
}

.up-dropzone__title {
  margin: 0;
  font-size: 0.94rem;
  font-weight: 600;
  color: rgb(17 24 39);
}

.dark .up-dropzone__title {
  color: rgb(243 244 246);
}

.up-dropzone__hint {
  margin: 0.3rem 0 0;
  font-size: 0.78rem;
  color: rgb(107 114 128);
}

.up-list {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  max-height: 20rem;
  overflow-y: auto;
  padding-right: 2px;
}

.up-item {
  padding: 0.75rem 0.85rem;
  border: 1px solid rgb(229 231 235);
  border-radius: 0.7rem;
  background: rgb(249 250 251);
}

.dark .up-item {
  border-color: rgb(55 65 81);
  background: rgb(31 41 55 / 0.85);
}

.up-item--done {
  border-color: rgb(134 239 172);
}

.up-item--error {
  border-color: rgb(252 165 165);
}

.up-item__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.up-item__name-wrap {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  min-width: 0;
}

.up-item__name {
  font-size: 0.86rem;
  font-weight: 600;
  color: rgb(17 24 39);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dark .up-item__name {
  color: rgb(243 244 246);
}

.up-item__size {
  flex-shrink: 0;
  font-size: 0.75rem;
  color: rgb(107 114 128);
}

.up-item__status {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  flex-shrink: 0;
}

.up-badge {
  font-size: 0.72rem;
  font-weight: 600;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  font-variant-numeric: tabular-nums;
}

.up-badge--ok {
  background: rgb(220 252 231);
  color: rgb(22 101 52);
}

.up-badge--run {
  background: rgb(224 242 254);
  color: rgb(3 105 161);
}

.up-badge--err {
  background: rgb(254 226 226);
  color: rgb(185 28 28);
}

.up-remove {
  width: 1.4rem;
  height: 1.4rem;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: rgb(156 163 175);
  font-size: 1rem;
  line-height: 1;
  cursor: pointer;
}

.up-remove:hover {
  background: rgb(229 231 235);
  color: rgb(55 65 81);
}

.up-bar {
  margin-top: 0.5rem;
  height: 5px;
  border-radius: 999px;
  background: rgb(229 231 235);
  overflow: hidden;
}

.dark .up-bar {
  background: rgb(55 65 81);
}

.up-bar__fill {
  height: 100%;
  background: linear-gradient(90deg, #00aeec, #38bdf8);
  transition: width 0.15s linear;
}

.up-item__hint {
  margin: 0.35rem 0 0;
  font-size: 0.74rem;
  color: rgb(3 105 161);
}

.up-item__error {
  margin: 0.35rem 0 0;
  font-size: 0.76rem;
  color: rgb(220 38 38);
  word-break: break-word;
}

.up-item__fields {
  margin-top: 0.55rem;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
}

@media (max-width: 560px) {
  .up-item__fields {
    grid-template-columns: 1fr;
  }
}

.up-item__prefix {
  font-size: 0.72rem;
  color: rgb(156 163 175);
}

.up-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding-top: 0.25rem;
}

.up-footer__meta {
  font-size: 0.78rem;
  color: rgb(107 114 128);
}

.up-footer__actions {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}
</style>
