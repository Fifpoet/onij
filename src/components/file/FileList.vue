<template>
  <div
    class="cloud-browser"
    :class="{ 'cloud-browser--drag': pageDragOver }"
    @dragover.prevent="onPageDragOver"
    @dragleave.prevent="onPageDragLeave"
    @drop.prevent="onPageDrop"
  >
    <!-- 顶部单行融合工具栏 -->
    <div class="cloud-toolbar">
      <div class="cloud-toolbar__nav">
        <button
          type="button"
          class="cloud-icon-btn"
          :disabled="folderHistory.length <= 1"
          aria-label="返回上级"
          title="返回上级"
          @click="goBack"
        >
          <n-icon :component="ArrowBackOutline" :size="17" />
        </button>

        <nav class="cloud-crumbs" aria-label="目录导航">
          <template v-for="(seg, idx) in folderNameHistory" :key="`${folderHistory[idx]}-${idx}`">
            <span v-if="idx > 0" class="cloud-crumbs__sep">/</span>
            <button
              type="button"
              class="cloud-crumbs__btn"
              :class="{ 'cloud-crumbs__btn--current': idx === folderNameHistory.length - 1 }"
              @click="jumpToCrumb(idx)"
            >
              {{ seg }}
            </button>
          </template>
        </nav>
      </div>

      <div class="cloud-toolbar__tools">
        <div class="cloud-search">
          <n-icon :component="SearchOutline" :size="15" class="cloud-search__icon" />
          <input
            v-model="searchKeyword"
            type="text"
            class="cloud-search__input"
            placeholder="搜索当前目录…"
            @keydown.enter="handleSearch"
          >
          <button
            v-if="searchKeyword"
            type="button"
            class="cloud-search__clear"
            aria-label="清空搜索"
            @click="clearSearch"
          >
            ×
          </button>
        </div>

        <button
          type="button"
          class="cloud-icon-btn"
          :aria-label="viewMode === 'grid' ? '切换为列表视图' : '切换为网格视图'"
          :title="viewMode === 'grid' ? '列表视图' : '网格视图'"
          @click="toggleViewMode"
        >
          <n-icon :component="viewMode === 'grid' ? ListOutline : GridOutline" :size="17" />
        </button>

        <button
          type="button"
          class="cloud-action-btn"
          @click="showFolderModal = true"
        >
          <n-icon :component="FolderOpenOutline" :size="16" />
          <span>新建文件夹</span>
        </button>

        <button
          type="button"
          class="cloud-action-btn cloud-action-btn--primary"
          @click="openUploadModal()"
        >
          <n-icon :component="CloudUploadOutline" :size="16" />
          <span>上传</span>
        </button>
      </div>
    </div>

    <!-- 拖拽上传提示遮罩 -->
    <div v-if="pageDragOver" class="cloud-drop-overlay">
      <div class="cloud-drop-overlay__box">
        <n-icon :component="CloudUploadOutline" :size="40" />
        <p>松开即可上传到「{{ currentFolderLabel }}」</p>
      </div>
    </div>

    <!-- 主内容区 -->
    <div class="cloud-body">
      <!-- 骨架加载态 -->
      <div v-if="loading && fileList.length === 0" class="cloud-grid">
        <div v-for="n in 8" :key="n" class="cloud-card cloud-card--skel">
          <div class="cloud-card__media cloud-skel" />
          <div class="cloud-card__info">
            <div class="cloud-skel cloud-skel--title" />
            <div class="cloud-skel cloud-skel--meta" />
          </div>
        </div>
      </div>

      <!-- 空态 -->
      <div v-else-if="fileList.length === 0 && !loading" class="cloud-empty">
        <div class="cloud-empty__icon">
          <n-icon :component="FolderOpenOutline" :size="30" />
        </div>
        <p class="cloud-empty__title">{{ searchKeyword.trim() ? '未找到匹配的文件' : '这个目录还是空的' }}</p>
        <p class="cloud-empty__desc">拖拽视频或文件到此处，或点击右上角「上传」</p>
      </div>

      <!-- 网格视图（类 B 站视频/媒体卡片质感） -->
      <div v-else-if="viewMode === 'grid'" class="cloud-grid">
        <article
          v-for="file in fileList"
          :key="file.id"
          class="cloud-card"
          :class="{
            'cloud-card--folder': isFolder(file.format),
            'cloud-card--video': isPlayableVideo(file),
          }"
          @click="handleFileClick(file)"
        >
          <div class="cloud-card__media">
            <!-- 文件夹 -->
            <div v-if="isFolder(file.format)" class="cloud-card__folder-art">
              <n-icon :component="FolderOutline" :size="44" />
            </div>

            <!-- 视频（带七牛截帧封面 + 播放浮标） -->
            <template v-else-if="isPlayableVideo(file)">
              <img
                v-if="!failedPosters[file.id] && fileVideoPosterSrc(file)"
                :src="fileVideoPosterSrc(file)"
                :alt="file.name"
                class="cloud-card__thumb"
                @error="markPosterFailed(file.id)"
              >
              <div v-else class="cloud-card__video-fallback">
                <n-icon :component="VideocamOutline" :size="38" />
              </div>
              <div class="cloud-card__play-mask">
                <span class="cloud-card__play-circle">
                  <n-icon :component="PlayOutline" :size="24" />
                </span>
              </div>
              <span class="cloud-card__pill cloud-card__pill--left">
                {{ extBadge(file.name) }}
              </span>
              <span class="cloud-card__pill cloud-card__pill--right">
                {{ formatFileSize(file.size || 0) }}
              </span>
            </template>

            <!-- 图片 -->
            <template v-else-if="isImage(file.format) && file.url">
              <img
                :src="fileImageSrc(file)"
                :alt="file.name"
                class="cloud-card__thumb"
              >
              <span class="cloud-card__pill cloud-card__pill--right">
                {{ formatFileSize(file.size || 0) }}
              </span>
            </template>

            <!-- 其他文件 -->
            <div v-else class="cloud-card__generic">
              <n-icon :component="getFileIcon(file.format)" :size="36" />
              <span class="cloud-card__ext">{{ extBadge(file.name) }}</span>
            </div>

            <!-- 悬停浮现轻操作图标 -->
            <div class="cloud-card__hover-actions" @click.stop>
              <button
                v-if="!isFolder(file.format)"
                type="button"
                class="cloud-mini-btn"
                title="下载"
                aria-label="下载"
                @click="downloadFile(file)"
              >
                <n-icon :component="DownloadOutline" :size="15" />
              </button>
              <button
                type="button"
                class="cloud-mini-btn cloud-mini-btn--danger"
                title="删除"
                aria-label="删除"
                @click="deleteFile(file)"
              >
                <n-icon :component="TrashOutline" :size="15" />
              </button>
            </div>
          </div>

          <div class="cloud-card__info">
            <h3 class="cloud-card__name" :title="file.name">{{ file.name }}</h3>
            <p class="cloud-card__meta">
              <template v-if="isFolder(file.format)">文件夹</template>
              <template v-else>
                <span>{{ formatFileSize(file.size || 0) }}</span>
                <span class="cloud-card__dot">·</span>
                <span>{{ formatFileDisplayTime(file) }}</span>
              </template>
            </p>
          </div>
        </article>
      </div>

      <!-- 列表视图 -->
      <div v-else class="cloud-list">
        <div
          v-for="file in fileList"
          :key="file.id"
          class="cloud-row"
          @click="handleFileClick(file)"
        >
          <div class="cloud-row__thumb-wrap">
            <img
              v-if="isImage(file.format) && file.url"
              :src="fileImageSrc(file)"
              :alt="file.name"
              class="cloud-row__thumb"
            >
            <img
              v-else-if="isPlayableVideo(file) && !failedPosters[file.id] && fileVideoPosterSrc(file)"
              :src="fileVideoPosterSrc(file)"
              :alt="file.name"
              class="cloud-row__thumb"
              @error="markPosterFailed(file.id)"
            >
            <div v-else class="cloud-row__icon" :class="{ 'cloud-row__icon--folder': isFolder(file.format) }">
              <n-icon :component="getFileIcon(file.format)" :size="20" />
            </div>
          </div>

          <div class="cloud-row__main">
            <span class="cloud-row__name" :title="file.name">{{ file.name }}</span>
            <span v-if="isPlayableVideo(file)" class="cloud-row__tag">视频</span>
          </div>

          <span class="cloud-row__size">
            {{ isFolder(file.format) ? '—' : formatFileSize(file.size || 0) }}
          </span>
          <span class="cloud-row__time">
            {{ isFolder(file.format) ? '文件夹' : formatFileDisplayTime(file) }}
          </span>

          <div class="cloud-row__actions" @click.stop>
            <button
              v-if="isPlayableVideo(file)"
              type="button"
              class="cloud-row-btn cloud-row-btn--play"
              title="播放"
              @click="handleFileClick(file)"
            >
              <n-icon :component="PlayOutline" :size="16" />
            </button>
            <button
              v-if="!isFolder(file.format)"
              type="button"
              class="cloud-row-btn"
              title="下载"
              @click="downloadFile(file)"
            >
              <n-icon :component="DownloadOutline" :size="16" />
            </button>
            <button
              type="button"
              class="cloud-row-btn cloud-row-btn--danger"
              title="删除"
              @click="deleteFile(file)"
            >
              <n-icon :component="TrashOutline" :size="16" />
            </button>
          </div>
        </div>
      </div>

      <div v-if="loading && fileList.length > 0" class="cloud-loading-mask">
        <n-spin size="medium" />
      </div>
    </div>

    <!-- 底部分页 -->
    <div v-if="totalCount > 0" class="cloud-footer">
      <span class="cloud-footer__summary">
        共 {{ totalCount }} 项 · 第 {{ currentPage }} / {{ totalPages || 1 }} 页
      </span>
      <n-pagination
        v-if="totalPages > 1 || pageSize !== 20"
        v-model:page="currentPage"
        :page-count="totalPages"
        :page-sizes="[20, 50, 100]"
        :page-size="pageSize"
        size="small"
        show-size-picker
        @update:page="handlePageChange"
        @update:page-size="handlePageSizeChange"
      />
    </div>
  </div>

  <FileUploadModal
    v-model:show="showUploadModal"
    :parent-id="currentParentId"
    :folder-path="folderPathSegments"
    :initial-files="droppedFiles"
    @uploaded="fetchFileList"
  />

  <FolderCreateModal
    v-model:show="showFolderModal"
    :parent-id="currentParentId"
    @created="fetchFileList"
  />

  <!-- 图片预览灯箱 -->
  <Teleport to="body">
    <div
      v-if="previewVisible"
      class="cloud-lightbox"
      @click="closePreview"
    >
      <div class="cloud-lightbox__stage" @wheel="handleZoom" @click.stop>
        <img
          :src="previewImage"
          class="cloud-lightbox__img"
          :style="{ transform: `scale(${zoomLevel})` }"
        >
        <button type="button" class="cloud-lightbox__btn cloud-lightbox__close" @click.stop="closePreview">
          ✕
        </button>
        <button
          type="button"
          class="cloud-lightbox__btn cloud-lightbox__nav cloud-lightbox__prev"
          :disabled="!hasPrevImage"
          @click.stop="prevImage"
        >
          ‹
        </button>
        <button
          type="button"
          class="cloud-lightbox__btn cloud-lightbox__nav cloud-lightbox__next"
          :disabled="!hasNextImage"
          @click.stop="nextImage"
        >
          ›
        </button>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { NIcon, NPagination, NSpin, useMessage } from 'naive-ui'
import {
  ArrowBackOutline,
  CloudUploadOutline,
  DownloadOutline,
  FolderOpenOutline,
  FolderOutline,
  GridOutline,
  ListOutline,
  PlayOutline,
  SearchOutline,
  TrashOutline,
  VideocamOutline,
} from '@vicons/ionicons5'
import { DeleteFileById, GetFileList } from '@/api'
import type { DeleteFileReq, FileDetail, GetFileListReq } from '@/api/types'
import {
  fileDownloadUrl,
  fileImageSrc,
  fileVideoPosterSrc,
  formatFileDisplayTime,
  formatFileSize,
  getFileExtension,
  getFileIcon,
  isFolder,
  isImage,
  isPlayableVideoName,
  isVideo,
} from '@/util'
import { downloadByPrivateUrl } from '@/util/qiniu'
import { useVideoPlayerStore } from '@/store/videoPlayer'
import FileUploadModal from './FileUploadModal.vue'
import FolderCreateModal from './FolderCreateModal.vue'

const message = useMessage()
const videoPlayer = useVideoPlayerStore()

const fileList = ref<FileDetail[]>([])
const loading = ref(false)
const currentPage = ref(1)
const pageSize = ref(20)
const totalCount = ref(0)
const totalPages = ref(0)
const searchKeyword = ref('')

const currentParentId = ref(0)
const initialized = ref(false)
const folderHistory = ref<number[]>([0])
const folderNameHistory = ref<string[]>(['根目录'])

const showUploadModal = ref(false)
const showFolderModal = ref(false)
const droppedFiles = ref<File[]>([])
const pageDragOver = ref(false)
const viewMode = ref<'grid' | 'list'>('grid')
const failedPosters = reactive<Record<number, boolean>>({})

const previewVisible = ref(false)
const previewImage = ref('')
const zoomLevel = ref(1)
const currentPreviewIndex = ref(-1)

const folderPathSegments = computed(() => folderNameHistory.value.slice(1))
const currentFolderLabel = computed(
  () => folderNameHistory.value[folderNameHistory.value.length - 1] || '根目录',
)

const imageFiles = computed(() => fileList.value.filter((file) => isImage(file.format) && file.url))
const hasPrevImage = computed(() => currentPreviewIndex.value > 0)
const hasNextImage = computed(() => currentPreviewIndex.value < imageFiles.value.length - 1)

function isPlayableVideo(file: FileDetail): boolean {
  return isVideo(file.format) && isPlayableVideoName(file.name)
}

function extBadge(name: string): string {
  const ext = getFileExtension(name)
  return ext ? ext.toUpperCase() : 'FILE'
}

function markPosterFailed(id: number) {
  failedPosters[id] = true
}

function openUploadModal(files: File[] = []) {
  droppedFiles.value = files
  showUploadModal.value = true
}

function onPageDragOver(e: DragEvent) {
  if (e.dataTransfer?.types?.includes('Files')) {
    pageDragOver.value = true
  }
}

function onPageDragLeave(e: DragEvent) {
  if (e.currentTarget === e.target) {
    pageDragOver.value = false
  }
}

function onPageDrop(e: DragEvent) {
  pageDragOver.value = false
  const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : []
  if (files.length) openUploadModal(files)
}

const prevImage = () => {
  if (!hasPrevImage.value) return
  currentPreviewIndex.value -= 1
  previewImage.value = fileImageSrc(imageFiles.value[currentPreviewIndex.value])
  zoomLevel.value = 1
}

const nextImage = () => {
  if (!hasNextImage.value) return
  currentPreviewIndex.value += 1
  previewImage.value = fileImageSrc(imageFiles.value[currentPreviewIndex.value])
  zoomLevel.value = 1
}

const fetchFileList = async (page: number = currentPage.value) => {
  if (loading.value) return
  loading.value = true
  try {
    const req: GetFileListReq = {
      parent_id: currentParentId.value,
      page,
      limit: pageSize.value,
      keyword: searchKeyword.value.trim() || undefined,
    }
    const response = await GetFileList(req)
    fileList.value = response.files ?? []
    currentPage.value = page
    totalCount.value = response.total || 0
    totalPages.value = Math.max(1, Math.ceil(totalCount.value / pageSize.value))
  } catch (error) {
    console.error('获取文件列表失败:', error)
    fileList.value = []
    totalCount.value = 0
    totalPages.value = 0
    message.error('获取文件列表失败')
  } finally {
    loading.value = false
  }
}

watch(currentParentId, () => {
  if (!initialized.value) return
  currentPage.value = 1
  void fetchFileList(1)
})

const goToRoot = () => {
  folderHistory.value = [0]
  folderNameHistory.value = ['根目录']
  currentParentId.value = 0
}

const jumpToCrumb = (idx: number) => {
  if (idx < 0 || idx >= folderHistory.value.length - 1) return
  folderHistory.value = folderHistory.value.slice(0, idx + 1)
  folderNameHistory.value = folderNameHistory.value.slice(0, idx + 1)
  currentParentId.value = folderHistory.value[idx]
}

const resolveCloudHome = async () => {
  loading.value = true
  try {
    const response = await GetFileList({ parent_id: 0, page: 1, limit: 100 })
    const cloud = response.files?.find((f) => isFolder(f.format) && f.name === 'cloud')
    if (cloud) {
      folderHistory.value = [0, cloud.id]
      folderNameHistory.value = ['根目录', 'cloud']
      currentParentId.value = cloud.id
    } else {
      goToRoot()
      message.warning('未找到 cloud 文件夹，已显示根目录')
    }
  } catch (error) {
    console.error('定位 cloud 文件夹失败:', error)
    goToRoot()
  } finally {
    initialized.value = true
    loading.value = false
    currentPage.value = 1
    await fetchFileList(1)
  }
}

onMounted(() => {
  void resolveCloudHome()
})

const enterFolder = (file: FileDetail) => {
  folderHistory.value.push(file.id)
  folderNameHistory.value.push(file.name)
  currentParentId.value = file.id
}

const handleFileClick = (file: FileDetail) => {
  if (isFolder(file.format)) {
    enterFolder(file)
    return
  }
  if (isPlayableVideo(file)) {
    videoPlayer.open(file.id)
    return
  }
  if (isImage(file.format) && file.url) {
    previewImage.value = fileImageSrc(file)
    previewVisible.value = true
    zoomLevel.value = 1
    currentPreviewIndex.value = imageFiles.value.findIndex((img) => img.id === file.id)
  }
}

const goBack = () => {
  if (folderHistory.value.length <= 1) return
  folderHistory.value.pop()
  folderNameHistory.value.pop()
  currentParentId.value = folderHistory.value[folderHistory.value.length - 1]
}

const handleSearch = () => {
  currentPage.value = 1
  void fetchFileList(1)
}

const clearSearch = () => {
  searchKeyword.value = ''
  currentPage.value = 1
  void fetchFileList(1)
}

const handlePageChange = (page: number) => {
  void fetchFileList(page)
}

const handlePageSizeChange = (size: number) => {
  pageSize.value = size
  currentPage.value = 1
  void fetchFileList(1)
}

const downloadFile = (file: FileDetail) => {
  const url = fileDownloadUrl(file)
  if (import.meta.env.DEV) {
    window.location.href = url
    return
  }
  downloadByPrivateUrl(url, file.name)
}

const deleteFile = async (file: FileDetail) => {
  const label = isFolder(file.format) ? '文件夹' : '文件'
  const confirmed = window.confirm(`确定要删除${label}「${file.name}」吗？此操作不可恢复。`)
  if (!confirmed) return
  try {
    const deleteData: DeleteFileReq = { file_id: file.id }
    const response = await DeleteFileById(deleteData)
    if (response.message === 'ok') {
      message.success('删除成功')
      void fetchFileList()
    } else {
      message.error(response.message || '删除失败')
    }
  } catch {
    message.error('删除失败')
  }
}

const toggleViewMode = () => {
  viewMode.value = viewMode.value === 'grid' ? 'list' : 'grid'
}

const closePreview = () => {
  previewVisible.value = false
  previewImage.value = ''
  currentPreviewIndex.value = -1
}

const handleZoom = (e: WheelEvent) => {
  e.preventDefault()
  if (e.deltaY < 0) {
    zoomLevel.value = Math.min(zoomLevel.value + 0.1, 3)
  } else {
    zoomLevel.value = Math.max(zoomLevel.value - 0.1, 0.5)
  }
}
</script>

<style scoped>
.cloud-browser {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  min-width: 0;
}

.cloud-toolbar {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.65rem 0.9rem;
  border: 1px solid rgb(229 231 235 / 0.9);
  border-radius: 0.9rem;
  background: rgb(255 255 255 / 0.88);
  backdrop-filter: blur(8px);
  box-shadow: 0 2px 10px rgb(15 23 42 / 0.035);
}

@media (max-width: 768px) {
  .cloud-toolbar {
    flex-wrap: wrap;
  }
}

.dark .cloud-toolbar {
  border-color: rgb(55 65 81 / 0.9);
  background: rgb(31 41 55 / 0.85);
}

.cloud-toolbar__nav {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  flex: 1 1 auto;
}

.cloud-crumbs {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.2rem;
  min-width: 0;
}

.cloud-crumbs__sep {
  color: rgb(203 213 225);
  font-size: 0.85rem;
}

.cloud-crumbs__btn {
  padding: 0.2rem 0.45rem;
  border: 0;
  border-radius: 0.4rem;
  background: transparent;
  color: rgb(107 114 128);
  font-size: 0.86rem;
  max-width: 10rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.cloud-crumbs__btn:hover:not(.cloud-crumbs__btn--current) {
  background: rgb(243 244 246);
  color: rgb(17 24 39);
}

.cloud-crumbs__btn--current {
  font-weight: 600;
  color: rgb(17 24 39);
  cursor: default;
}

.dark .cloud-crumbs__btn {
  color: rgb(156 163 175);
}

.dark .cloud-crumbs__btn:hover:not(.cloud-crumbs__btn--current) {
  background: rgb(55 65 81);
  color: #fff;
}

.dark .cloud-crumbs__btn--current {
  color: rgb(243 244 246);
}

.cloud-toolbar__tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.45rem;
}

.cloud-search {
  position: relative;
  display: flex;
  align-items: center;
}

.cloud-search__icon {
  position: absolute;
  left: 0.6rem;
  color: rgb(156 163 175);
  pointer-events: none;
}

.cloud-search__input {
  height: 2rem;
  width: 11.5rem;
  padding: 0 1.6rem 0 1.9rem;
  border: 1px solid rgb(229 231 235);
  border-radius: 0.55rem;
  background: rgb(249 250 251);
  font-size: 0.82rem;
  color: rgb(17 24 39);
  outline: none;
  transition: border-color 0.15s ease, width 0.18s ease, background-color 0.15s ease;
}

.cloud-search__input:focus {
  border-color: #00aeec;
  background: #fff;
  width: 13.5rem;
}

.dark .cloud-search__input {
  border-color: rgb(75 85 99);
  background: rgb(17 24 39);
  color: rgb(243 244 246);
}

.cloud-search__clear {
  position: absolute;
  right: 0.35rem;
  border: 0;
  background: transparent;
  color: rgb(156 163 175);
  font-size: 1rem;
  cursor: pointer;
}

.cloud-icon-btn {
  width: 2rem;
  height: 2rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgb(229 231 235);
  border-radius: 0.55rem;
  background: rgb(255 255 255 / 0.9);
  color: rgb(75 85 99);
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.cloud-icon-btn:hover:not(:disabled) {
  border-color: rgb(191 219 254);
  background: rgb(239 246 255);
  color: rgb(37 99 235);
}

.cloud-icon-btn:disabled {
  opacity: 0.38;
  cursor: not-allowed;
}

.dark .cloud-icon-btn {
  border-color: rgb(75 85 99);
  background: rgb(31 41 55);
  color: rgb(209 213 219);
}

.cloud-action-btn {
  height: 2rem;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0 0.75rem;
  border: 1px solid rgb(229 231 235);
  border-radius: 0.55rem;
  background: #fff;
  color: rgb(55 65 81);
  font-size: 0.82rem;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.cloud-action-btn:hover {
  border-color: rgb(203 213 225);
  background: rgb(249 250 251);
}

.dark .cloud-action-btn {
  border-color: rgb(75 85 99);
  background: rgb(31 41 55);
  color: rgb(229 231 235);
}

.cloud-action-btn--primary {
  border-color: #00aeec;
  background: #00aeec;
  color: #fff;
}

.cloud-action-btn--primary:hover {
  border-color: #009bd6;
  background: #009bd6;
  color: #fff;
}

.cloud-drop-overlay {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 0.9rem;
  background: rgb(0 174 236 / 0.12);
  backdrop-filter: blur(4px);
  border: 2px dashed #00aeec;
  pointer-events: none;
}

.cloud-drop-overlay__box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.45rem;
  padding: 1.5rem 2.25rem;
  border-radius: 0.9rem;
  background: rgb(255 255 255 / 0.95);
  color: #0284c7;
  font-weight: 600;
  box-shadow: 0 12px 30px rgb(0 0 0 / 0.12);
}

.dark .cloud-drop-overlay__box {
  background: rgb(17 24 39 / 0.95);
  color: #38bdf8;
}

.cloud-body {
  position: relative;
  min-height: 22rem;
}

.cloud-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.95rem;
}

@media (min-width: 640px) {
  .cloud-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 1.1rem;
  }
}

@media (min-width: 1024px) {
  .cloud-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 1.2rem;
  }
}

.cloud-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid rgb(229 231 235 / 0.9);
  border-radius: 0.85rem;
  background: rgb(255 255 255 / 0.92);
  backdrop-filter: blur(8px);
  box-shadow: 0 2px 10px rgb(15 23 42 / 0.04);
  cursor: pointer;
  transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
}

.cloud-card:hover {
  transform: translateY(-3px);
  border-color: rgb(125 211 252);
  box-shadow: 0 12px 24px -10px rgb(15 23 42 / 0.14);
}

.dark .cloud-card {
  border-color: rgb(55 65 81 / 0.9);
  background: rgb(31 41 55 / 0.88);
}

.dark .cloud-card:hover {
  border-color: rgb(56 189 248 / 0.7);
}

.cloud-card--skel {
  pointer-events: none;
}

.cloud-card__media {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 10;
  overflow: hidden;
  background: rgb(241 245 249);
}

.dark .cloud-card__media {
  background: rgb(17 24 39);
}

.cloud-card__thumb {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.32s ease;
}

.cloud-card:hover .cloud-card__thumb {
  transform: scale(1.04);
}

.cloud-card__folder-art {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, rgb(239 246 255), rgb(224 242 254));
  color: #0284c7;
}

.dark .cloud-card__folder-art {
  background: linear-gradient(135deg, rgb(30 41 59), rgb(15 23 42));
  color: #38bdf8;
}

.cloud-card__video-fallback {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, rgb(15 23 42), rgb(30 41 59));
  color: rgb(148 163 184);
}

.cloud-card__play-mask {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(transparent 45%, rgb(0 0 0 / 0.55));
  transition: background-color 0.2s ease;
}

.cloud-card:hover .cloud-card__play-mask {
  background: linear-gradient(rgb(0 0 0 / 0.14), rgb(0 0 0 / 0.6));
}

.cloud-card__play-circle {
  width: 2.75rem;
  height: 2.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
  padding-left: 3px;
  border-radius: 999px;
  background: rgb(15 23 42 / 0.62);
  backdrop-filter: blur(6px);
  border: 1px solid rgb(255 255 255 / 0.25);
  color: #fff;
  transition: transform 0.18s ease, background-color 0.18s ease, border-color 0.18s ease;
}

.cloud-card:hover .cloud-card__play-circle {
  transform: scale(1.1);
  background: #00aeec;
  border-color: transparent;
}

.cloud-card__generic {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  color: rgb(100 116 139);
}

.cloud-card__ext {
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  padding: 0.08rem 0.42rem;
  border-radius: 0.3rem;
  background: rgb(226 232 240);
  color: rgb(51 65 85);
}

.dark .cloud-card__ext {
  background: rgb(51 65 85);
  color: rgb(226 232 240);
}

.cloud-card__pill {
  position: absolute;
  bottom: 0.45rem;
  padding: 0.1rem 0.45rem;
  border-radius: 0.35rem;
  background: rgb(15 23 42 / 0.72);
  backdrop-filter: blur(4px);
  color: #fff;
  font-size: 0.68rem;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.cloud-card__pill--left {
  left: 0.45rem;
  background: rgb(0 174 236 / 0.88);
}

.cloud-card__pill--right {
  right: 0.45rem;
}

.cloud-card__hover-actions {
  position: absolute;
  top: 0.45rem;
  right: 0.45rem;
  z-index: 3;
  display: flex;
  gap: 0.3rem;
  opacity: 0;
  transform: translateY(-2px);
  transition: opacity 0.16s ease, transform 0.16s ease;
}

.cloud-card:hover .cloud-card__hover-actions {
  opacity: 1;
  transform: translateY(0);
}

@media (hover: none) {
  .cloud-card__hover-actions {
    opacity: 1;
    transform: none;
  }
}

.cloud-mini-btn {
  width: 1.75rem;
  height: 1.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 0.45rem;
  background: rgb(15 23 42 / 0.72);
  backdrop-filter: blur(6px);
  color: #fff;
  cursor: pointer;
  transition: background-color 0.14s ease;
}

.cloud-mini-btn:hover {
  background: #00aeec;
}

.cloud-mini-btn--danger:hover {
  background: rgb(220 38 38);
}

.cloud-card__info {
  padding: 0.68rem 0.78rem 0.78rem;
}

.cloud-card__name {
  margin: 0;
  font-size: 0.88rem;
  font-weight: 600;
  line-height: 1.35;
  color: rgb(17 24 39);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}

.dark .cloud-card__name {
  color: rgb(243 244 246);
}

.cloud-card__meta {
  margin: 0.28rem 0 0;
  font-size: 0.74rem;
  color: rgb(107 114 128);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cloud-card__dot {
  margin: 0 0.28rem;
}

/* 列表视图 */
.cloud-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.cloud-row {
  display: flex;
  align-items: center;
  gap: 0.8rem;
  padding: 0.6rem 0.85rem;
  border: 1px solid rgb(229 231 235 / 0.9);
  border-radius: 0.75rem;
  background: rgb(255 255 255 / 0.9);
  backdrop-filter: blur(6px);
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.cloud-row:hover {
  border-color: rgb(125 211 252);
  box-shadow: 0 6px 16px -10px rgb(15 23 42 / 0.14);
}

.dark .cloud-row {
  border-color: rgb(55 65 81 / 0.9);
  background: rgb(31 41 55 / 0.85);
}

.cloud-row__thumb-wrap {
  flex-shrink: 0;
  width: 3rem;
  height: 2.25rem;
  border-radius: 0.45rem;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgb(241 245 249);
}

.dark .cloud-row__thumb-wrap {
  background: rgb(17 24 39);
}

.cloud-row__thumb {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.cloud-row__icon {
  color: rgb(100 116 139);
}

.cloud-row__icon--folder {
  color: #0284c7;
}

.cloud-row__main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.cloud-row__name {
  font-size: 0.88rem;
  font-weight: 500;
  color: rgb(17 24 39);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dark .cloud-row__name {
  color: rgb(243 244 246);
}

.cloud-row__tag {
  flex-shrink: 0;
  padding: 0.08rem 0.4rem;
  border-radius: 999px;
  background: rgb(224 242 254);
  color: rgb(2 132 199);
  font-size: 0.68rem;
  font-weight: 600;
}

.dark .cloud-row__tag {
  background: rgb(12 74 110 / 0.6);
  color: #38bdf8;
}

.cloud-row__size {
  flex-shrink: 0;
  width: 5.2rem;
  text-align: right;
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
  color: rgb(107 114 128);
}

.cloud-row__time {
  flex-shrink: 0;
  width: 9.2rem;
  text-align: right;
  font-size: 0.8rem;
  color: rgb(107 114 128);
}

.cloud-row__actions {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.cloud-row-btn {
  width: 1.9rem;
  height: 1.9rem;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 0.45rem;
  background: transparent;
  color: rgb(107 114 128);
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.cloud-row-btn:hover {
  background: rgb(243 244 246);
  color: rgb(17 24 39);
}

.cloud-row-btn--play:hover {
  background: rgb(224 242 254);
  color: #0284c7;
}

.cloud-row-btn--danger:hover {
  background: rgb(254 226 226);
  color: rgb(220 38 38);
}

.dark .cloud-row-btn:hover {
  background: rgb(55 65 81);
  color: #fff;
}

@media (max-width: 768px) {
  .cloud-row__size,
  .cloud-row__time {
    display: none;
  }
  .cloud-search__input {
    width: 9.5rem;
  }
  .cloud-search__input:focus {
    width: 10.5rem;
  }
}

.cloud-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 4rem 1.5rem;
  border: 1.5px dashed rgb(209 213 219);
  border-radius: 1rem;
  background: rgb(255 255 255 / 0.65);
  text-align: center;
}

.dark .cloud-empty {
  border-color: rgb(75 85 99);
  background: rgb(31 41 55 / 0.55);
}

.cloud-empty__icon {
  width: 3.5rem;
  height: 3.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  background: rgb(224 242 254);
  color: #0284c7;
  margin-bottom: 0.75rem;
}

.dark .cloud-empty__icon {
  background: rgb(12 74 110 / 0.5);
  color: #38bdf8;
}

.cloud-empty__title {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
  color: rgb(17 24 39);
}

.dark .cloud-empty__title {
  color: rgb(243 244 246);
}

.cloud-empty__desc {
  margin: 0.35rem 0 0;
  font-size: 0.85rem;
  color: rgb(107 114 128);
}

.cloud-loading-mask {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 0.85rem;
  background: rgb(255 255 255 / 0.65);
  backdrop-filter: blur(2px);
  z-index: 5;
}

.dark .cloud-loading-mask {
  background: rgb(17 24 39 / 0.55);
}

.cloud-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.35rem 0.25rem 0.75rem;
}

.cloud-footer__summary {
  font-size: 0.8rem;
  color: rgb(107 114 128);
}

.cloud-skel {
  background: linear-gradient(90deg, rgb(229 231 235 / 0.65) 25%, rgb(243 244 246 / 0.9) 50%, rgb(229 231 235 / 0.65) 75%);
  background-size: 200% 100%;
  animation: cloudShimmer 1.35s infinite linear;
}

.dark .cloud-skel {
  background: linear-gradient(90deg, rgb(55 65 81 / 0.55) 25%, rgb(75 85 99 / 0.75) 50%, rgb(55 65 81 / 0.55) 75%);
  background-size: 200% 100%;
}

.cloud-skel--title {
  height: 0.95rem;
  width: 78%;
  border-radius: 0.3rem;
}

.cloud-skel--meta {
  height: 0.72rem;
  width: 48%;
  margin-top: 0.45rem;
  border-radius: 0.25rem;
}

@keyframes cloudShimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.cloud-lightbox {
  position: fixed;
  inset: 0;
  z-index: 400;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgb(5 8 15 / 0.85);
  backdrop-filter: blur(8px);
}

.cloud-lightbox__stage {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.cloud-lightbox__img {
  max-width: 92vw;
  max-height: 90vh;
  border-radius: 0.5rem;
  object-fit: contain;
  transition: transform 0.18s ease;
}

.cloud-lightbox__btn {
  position: absolute;
  border: 1px solid rgb(255 255 255 / 0.2);
  border-radius: 999px;
  background: rgb(15 23 42 / 0.7);
  backdrop-filter: blur(6px);
  color: #fff;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.15s ease;
}

.cloud-lightbox__btn:hover:not(:disabled) {
  background: #00aeec;
  border-color: transparent;
}

.cloud-lightbox__btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.cloud-lightbox__close {
  top: 1.25rem;
  right: 1.25rem;
  width: 2.35rem;
  height: 2.35rem;
  font-size: 1rem;
}

.cloud-lightbox__nav {
  top: 50%;
  transform: translateY(-50%);
  width: 2.75rem;
  height: 2.75rem;
  font-size: 1.5rem;
}

.cloud-lightbox__prev {
  left: 1.25rem;
}

.cloud-lightbox__next {
  right: 1.25rem;
}
</style>
