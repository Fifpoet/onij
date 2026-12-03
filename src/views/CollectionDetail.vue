<template>
  <PageContent>
    <div class="collection-page py-4 md:py-8">
      <!-- 目录模式：未指定 ?id= 时展示全部合集 -->
      <template v-if="!hasId">
        <div class="col-dir__header">
          <div class="col-dir__title-wrap">
            <h1 class="browse-section-title border-l-4 border-purple-500 pl-2">歌单合集</h1>
            <span v-if="!listLoading" class="col-dir__count">{{ collections.length }} 个合集</span>
          </div>
          <div class="col-dir__actions">
            <div v-if="creatingOpen" class="col-dir__create-inline">
              <input
                v-model="newColName"
                type="text"
                class="col-dir__input"
                placeholder="输入合集名称…"
                maxlength="40"
                @keydown.enter.prevent="submitCreate"
                @keydown.esc="creatingOpen = false"
              >
              <n-button type="primary" size="small" :loading="creating" :focusable="false" @click="submitCreate">
                创建
              </n-button>
              <n-button size="small" quaternary :focusable="false" @click="creatingOpen = false">
                取消
              </n-button>
            </div>
            <n-button v-else type="primary" size="small" :focusable="false" @click="creatingOpen = true">
              <template #icon>
                <n-icon :component="AddOutline" />
              </template>
              新建合集
            </n-button>
          </div>
        </div>

        <div v-if="listLoading" class="col-grid">
          <div v-for="n in 6" :key="n" class="col-card col-card--skeleton">
            <div class="col-card__cover-wrap col-skel" />
            <div class="col-card__body">
              <div class="col-skel col-skel--line" />
              <div class="col-skel col-skel--sub" />
            </div>
          </div>
        </div>

        <div v-else-if="collections.length === 0" class="col-empty">
          <div class="col-empty__icon">♪</div>
          <p class="col-empty__title">还没有歌单合集</p>
          <p class="col-empty__desc">点击右上角「新建合集」整理你喜欢的曲目</p>
        </div>

        <div v-else class="col-grid">
          <article
            v-for="item in collections"
            :key="item.id"
            class="col-card"
            @click="openCollection(item.id)"
          >
            <div class="col-card__cover-wrap">
              <img
                :src="item.cover_url || defaultCover"
                :alt="item.name"
                class="col-card__cover"
              >
              <span class="col-card__badge">{{ item.song_count }} 首</span>
            </div>
            <div class="col-card__body">
              <h2 class="col-card__name" :title="item.name">{{ item.name }}</h2>
              <p class="col-card__meta">更新于 {{ formatUpdated(item.updated_at) }}</p>
            </div>
          </article>
        </div>
      </template>

      <!-- 详情模式：指定 ?id= -->
      <template v-else>
        <div class="col-detail__nav">
          <button type="button" class="col-back-btn" @click="goList">
            <n-icon :component="ArrowBackOutline" :size="16" />
            <span>全部合集</span>
          </button>
        </div>

        <div v-if="loading" class="col-detail-card col-detail-card--loading">
          <div class="col-detail-skel__top">
            <div class="col-skel col-detail-skel__cover" />
            <div class="col-detail-skel__info">
              <div class="col-skel col-detail-skel__title" />
              <div class="col-skel col-detail-skel__meta" />
              <div class="col-skel col-detail-skel__btns" />
            </div>
          </div>
        </div>

        <div v-else-if="collection" class="col-detail-card overflow-hidden min-w-0">
          <div class="flex flex-col gap-4 px-3 py-5 sm:flex-row sm:items-start sm:gap-6 sm:p-6">
            <div class="flex shrink-0 justify-center sm:justify-start relative">
              <img
                :src="displayCover"
                :alt="collection.name"
                class="h-36 w-36 rounded-xl object-cover shadow-md sm:h-48 sm:w-48 md:h-60 md:w-60"
              >
              <label
                v-if="editing"
                class="absolute inset-0 flex cursor-pointer items-center justify-center rounded-xl bg-black/45 text-sm text-white opacity-0 transition-opacity hover:opacity-100"
              >
                更换封面
                <input
                  type="file"
                  accept="image/*"
                  class="sr-only"
                  @change="onCoverPicked"
                >
              </label>
            </div>

            <div class="min-w-0 flex-1 text-left select-none">
              <input
                v-if="editing"
                v-model="nameDraft"
                class="mb-3 w-full max-w-xl rounded-lg border border-gray-300 bg-transparent px-2.5 py-1 text-2xl font-bold text-gray-900 outline-none focus:border-blue-500 dark:border-gray-600 dark:text-gray-100 sm:text-3xl md:text-4xl"
                @blur="commitName"
                @keydown.enter.prevent="commitName"
              >
              <h1
                v-else
                class="mb-2 text-2xl font-bold leading-tight text-gray-900 dark:text-gray-100 sm:mb-3 sm:text-3xl md:text-4xl"
              >
                {{ collection.name }}
              </h1>

              <p class="mb-4 text-sm text-gray-500 dark:text-gray-400 md:text-base">
                {{ songs.length }} 首歌
                <template v-if="totalMinutes > 0">
                  <span class="mx-1.5 text-gray-300 dark:text-gray-600">·</span>
                  约 {{ totalMinutes }} 分钟
                </template>
              </p>

              <div class="mb-4 flex flex-wrap items-center gap-2">
                <n-button
                  v-if="songs.length > 0"
                  type="primary"
                  :focusable="false"
                  @click="onPlayAll"
                >
                  <template #icon>
                    <n-icon :component="PlayOutline" />
                  </template>
                  全部播放
                </n-button>

                <n-button :focusable="false" @click="editing = !editing">
                  <template #icon>
                    <n-icon :component="editing ? CheckmarkOutline : CreateOutline" />
                  </template>
                  {{ editing ? '完成' : '编辑' }}
                </n-button>

                <div v-if="editing" class="relative collection-add-wrap">
                  <n-button :focusable="false" @click.stop="toggleAddPanel">
                    <template #icon>
                      <n-icon :component="AddOutline" />
                    </template>
                    添加歌曲
                  </n-button>
                  <div
                    v-if="addPanelOpen"
                    class="collection-add-panel absolute left-0 z-20 mt-2 w-72 max-h-80 overflow-auto rounded-xl border border-gray-200 bg-white p-2 shadow-xl dark:border-gray-600 dark:bg-gray-800"
                    @click.stop
                  >
                    <p v-if="!playingSongs.length" class="px-2 py-3 text-sm text-gray-500">
                      当前没有正在播放 / 队列中的歌曲
                    </p>
                    <button
                      v-for="song in playingSongs"
                      :key="song.id"
                      type="button"
                      class="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-gray-100 dark:hover:bg-gray-700"
                      @click="addSongFromQueue(song)"
                    >
                      <div class="min-w-0 flex-1">
                        <div class="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
                          {{ song.name }}
                        </div>
                        <div class="truncate text-xs text-gray-500">
                          {{ artistLine(song) }}
                        </div>
                      </div>
                      <span class="shrink-0 text-xs text-blue-600">加到本合集</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="border-t border-gray-200/80 px-2 py-3 dark:border-gray-700/80 sm:px-6 sm:py-4">
            <div v-if="songs.length === 0" class="py-8 text-center text-sm text-gray-500 md:text-base">
              暂无歌曲，点击「编辑」后可从当前播放列表添加
            </div>
            <div v-else>
              <div
                v-for="(song, idx) in songs"
                :key="song.id"
                class="flex items-center gap-2"
              >
                <SongItem
                  class="min-w-0 flex-1"
                  :song="song"
                  :index="idx + 1"
                  :show-cover="false"
                  :show-album-name="false"
                  variant="album"
                  show-mv
                />
                <button
                  v-if="editing"
                  type="button"
                  class="shrink-0 rounded-md px-2 py-1 text-sm text-red-500 transition-colors hover:bg-red-50 dark:hover:bg-red-950/40"
                  @click="removeSong(song.id)"
                >
                  移除
                </button>
              </div>
            </div>
          </div>
        </div>

        <div v-else class="col-empty">
          <div class="col-empty__icon">!</div>
          <p class="col-empty__title">未找到该合集</p>
          <p class="col-empty__desc">合集可能已被删除或链接参数无效</p>
          <n-button type="primary" size="small" :focusable="false" class="mt-3" @click="goList">
            返回全部合集
          </n-button>
        </div>
      </template>
    </div>
  </PageContent>
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useMessage, NButton, NIcon } from 'naive-ui'
import {
  AddOutline,
  ArrowBackOutline,
  CheckmarkOutline,
  CreateOutline,
  PlayOutline,
} from '@vicons/ionicons5'
import PageContent from '@/components/layout/PageContent.vue'
import SongItem from '@/components/music/MusicListItem.vue'
import {
  AddCollectionSongs,
  CreateCollection,
  DetailCollection,
  ListCollections,
  RemoveCollectionSong,
  UpdateCollection,
  type CollectionDTO,
} from '@/api/collection'
import { getSongDetail } from '@/api/netease/search'
import type { ViewMusicListItem } from '@/api/view/music'
import { usePlayQueueStore } from '@/store/playQueue'
import { uploadToQiniu } from '@/util/qiniu'
import { prefetchMusicMvForQueue } from '@/player/musicMvCache'

const defaultCover = 'https://p1.music.126.net/6y-UleORITEDbvrOLV0Q8A==/5639395138885805.jpg'

const route = useRoute()
const router = useRouter()
const message = useMessage()
const playQueue = usePlayQueueStore()

const currentId = computed(() => String(route.query.id ?? '').trim())
const hasId = computed(() => Boolean(currentId.value))

// 目录模式状态
const listLoading = ref(false)
const collections = ref<CollectionDTO[]>([])
const creatingOpen = ref(false)
const creating = ref(false)
const newColName = ref('')

// 详情模式状态
const loading = ref(false)
const editing = ref(false)
const addPanelOpen = ref(false)
const collection = ref<CollectionDTO | null>(null)
const songs = ref<ViewMusicListItem[]>([])
const nameDraft = ref('')
let committingName = false

const displayCover = computed(() => collection.value?.cover_url || songs.value[0]?.cover_file_url || defaultCover)

const totalMinutes = computed(() => {
  const sec = songs.value.reduce((acc, s) => acc + (Number(s.time_long) || 0), 0)
  return Math.max(0, Math.round(sec / 60))
})

const playingSongs = computed<ViewMusicListItem[]>(() => {
  const list: ViewMusicListItem[] = []
  if (playQueue.nowPlaying) list.push(playQueue.nowPlaying)
  for (const s of playQueue.queue) list.push(s)
  return list
})

function formatUpdated(ts: number): string {
  if (!ts) return '刚刚'
  const ms = ts > 1e12 ? ts : ts * 1000
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return '—'
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function openCollection(id: string) {
  void router.push({ path: '/collection', query: { id } })
}

function goList() {
  editing.value = false
  addPanelOpen.value = false
  void router.push({ path: '/collection' })
}

function artistLine(song: ViewMusicListItem) {
  const arts = song.display_artists?.length ? song.display_artists : song.artists
  return (arts ?? []).map((a) => a.artist_name).join('/')
}

async function loadList() {
  listLoading.value = true
  try {
    const resp = await ListCollections('')
    collections.value = resp.items ?? []
  } catch (e) {
    message.error(e instanceof Error ? e.message : '加载合集列表失败')
    collections.value = []
  } finally {
    listLoading.value = false
  }
}

async function submitCreate() {
  const name = newColName.value.trim()
  if (!name || creating.value) return
  creating.value = true
  try {
    const resp = await CreateCollection({ name })
    newColName.value = ''
    creatingOpen.value = false
    message.success('合集已创建')
    if (resp.item?.id) {
      openCollection(resp.item.id)
    } else {
      await loadList()
    }
  } catch (e) {
    message.error(e instanceof Error ? e.message : '创建合集失败')
  } finally {
    creating.value = false
  }
}

async function loadDetail(id: string) {
  loading.value = true
  editing.value = false
  addPanelOpen.value = false
  try {
    const resp = await DetailCollection(id)
    collection.value = resp.item ?? null
    nameDraft.value = resp.item?.name ?? ''
    const ids = resp.item?.song_ids ?? []
    if (!ids.length) {
      songs.value = []
      return
    }
    const detail = await getSongDetail(ids)
    const byId = new Map((detail.songs ?? []).map((s) => [s.id, s]))
    songs.value = ids
      .map((sid) => {
        const d = byId.get(sid)
        if (!d) return null
        return {
          id: d.id,
          name: d.name,
          time_long: d.dt / 1000,
          album_id: d.al.id,
          album_name: d.al.name,
          cover_file_url: d.al.picUrl || defaultCover,
          artists: d.ar.map((a) => ({ artist_id: a.id, artist_name: a.name })),
          display_artists: d.ar.map((a) => ({ artist_id: a.id, artist_name: a.name })),
          mv_url: undefined,
        } as ViewMusicListItem
      })
      .filter(Boolean) as ViewMusicListItem[]
    prefetchMusicMvForQueue(ids)
  } catch (e) {
    message.error(e instanceof Error ? e.message : '加载合集失败')
    collection.value = null
    songs.value = []
  } finally {
    loading.value = false
  }
}

function onPlayAll() {
  if (!songs.value.length) return
  const r = playQueue.enqueueMany(songs.value)
  if (r === 'playing') message.success('开始播放')
  else if (r === 'added') message.success(`已加入 ${songs.value.length} 首`)
}

async function commitName() {
  if (!collection.value || committingName) return
  const name = nameDraft.value.trim()
  if (!name || name === collection.value.name) {
    nameDraft.value = collection.value.name
    return
  }
  committingName = true
  try {
    const resp = await UpdateCollection({ id: collection.value.id, name })
    if (resp.item) collection.value = { ...collection.value, ...resp.item }
  } catch (e) {
    message.error(e instanceof Error ? e.message : '改名失败')
    nameDraft.value = collection.value.name
  } finally {
    committingName = false
  }
}

async function onCoverPicked(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !collection.value) return
  try {
    const up = await uploadToQiniu(file, ['collection'])
    const resp = await UpdateCollection({ id: collection.value.id, cover_url: up.url })
    if (resp.item) collection.value = { ...collection.value, ...resp.item }
    message.success('封面已更新')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '封面上传失败')
  }
}

function toggleAddPanel() {
  addPanelOpen.value = !addPanelOpen.value
}

async function addSongFromQueue(song: ViewMusicListItem) {
  if (!collection.value) return
  if ((collection.value.song_ids ?? []).includes(song.id)) {
    message.warning('已在合集中')
    return
  }
  try {
    const resp = await AddCollectionSongs({
      id: collection.value.id,
      songs: [
        {
          song_id: song.id,
          song_name: song.name,
          artist_names: artistLine(song),
        },
      ],
    })
    if (resp.item) collection.value = resp.item
    if (!collection.value.cover_url && song.cover_file_url) {
      try {
        const u = await UpdateCollection({
          id: collection.value.id,
          cover_url: song.cover_file_url,
        })
        if (u.item) collection.value = { ...collection.value, ...u.item }
      } catch {
        /* ignore */
      }
    }
    await loadDetail(collection.value.id)
    message.success('已加入合集')
  } catch (e) {
    message.error(e instanceof Error ? e.message : '添加失败')
  }
}

async function removeSong(songId: number) {
  if (!collection.value) return
  try {
    const resp = await RemoveCollectionSong({ id: collection.value.id, song_id: songId })
    if (resp.item) collection.value = resp.item
    songs.value = songs.value.filter((s) => s.id !== songId)
  } catch (e) {
    message.error(e instanceof Error ? e.message : '移除失败')
  }
}

function onDocClick(e: MouseEvent) {
  if (!addPanelOpen.value) return
  const t = e.target as HTMLElement | null
  if (t?.closest('.collection-add-wrap')) return
  addPanelOpen.value = false
}

function syncRoute() {
  if (currentId.value) {
    void loadDetail(currentId.value)
  } else {
    collection.value = null
    songs.value = []
    loading.value = false
    void loadList()
  }
}

watch(currentId, () => {
  syncRoute()
})

watch(editing, (v) => {
  if (!v) addPanelOpen.value = false
  else nameDraft.value = collection.value?.name ?? ''
})

onMounted(() => {
  document.addEventListener('click', onDocClick)
  syncRoute()
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
})
</script>

<style scoped>
.col-dir__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 1.25rem;
}

.col-dir__title-wrap {
  display: flex;
  align-items: baseline;
  gap: 0.75rem;
}

.col-dir__count {
  font-size: 0.85rem;
  color: rgb(107 114 128);
}

.col-dir__create-inline {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.col-dir__input {
  height: 1.85rem;
  width: 11rem;
  padding: 0 0.65rem;
  border: 1px solid rgb(209 213 219);
  border-radius: 0.45rem;
  background: rgb(255 255 255 / 0.9);
  font-size: 0.85rem;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.col-dir__input:focus {
  border-color: rgb(147 51 234);
  box-shadow: 0 0 0 2px rgb(147 51 234 / 0.18);
}

.dark .col-dir__input {
  border-color: rgb(75 85 99);
  background: rgb(31 41 55);
  color: rgb(243 244 246);
}

.col-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
}

@media (min-width: 640px) {
  .col-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 1.15rem;
  }
}

@media (min-width: 1024px) {
  .col-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 1.25rem;
  }
}

.col-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid rgb(229 231 235 / 0.9);
  border-radius: 0.9rem;
  background: rgb(255 255 255 / 0.9);
  backdrop-filter: blur(8px);
  box-shadow: 0 2px 10px rgb(15 23 42 / 0.04);
  cursor: pointer;
  transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
}

.col-card:hover {
  transform: translateY(-3px);
  border-color: rgb(192 132 252 / 0.7);
  box-shadow: 0 12px 24px -8px rgb(15 23 42 / 0.12);
}

.dark .col-card {
  border-color: rgb(55 65 81 / 0.85);
  background: rgb(31 41 55 / 0.88);
}

.col-card--skeleton {
  pointer-events: none;
}

.col-card__cover-wrap {
  position: relative;
  width: 100%;
  aspect-ratio: 1 / 1;
  overflow: hidden;
  background: rgb(243 244 246);
}

.dark .col-card__cover-wrap {
  background: rgb(17 24 39);
}

.col-card__cover {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.35s ease;
}

.col-card:hover .col-card__cover {
  transform: scale(1.04);
}

.col-card__badge {
  position: absolute;
  right: 0.5rem;
  bottom: 0.5rem;
  padding: 0.15rem 0.5rem;
  border-radius: 999px;
  background: rgb(15 23 42 / 0.68);
  backdrop-filter: blur(4px);
  color: #fff;
  font-size: 0.72rem;
  font-weight: 500;
}

.col-card__body {
  padding: 0.75rem 0.85rem 0.85rem;
}

.col-card__name {
  margin: 0;
  font-size: 0.98rem;
  font-weight: 600;
  color: rgb(17 24 39);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dark .col-card__name {
  color: rgb(243 244 246);
}

.col-card__meta {
  margin: 0.25rem 0 0;
  font-size: 0.76rem;
  color: rgb(107 114 128);
}

.col-detail__nav {
  margin-bottom: 0.75rem;
}

.col-back-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.35rem 0.7rem;
  border: 1px solid rgb(229 231 235);
  border-radius: 999px;
  background: rgb(255 255 255 / 0.82);
  color: rgb(55 65 81);
  font-size: 0.84rem;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.col-back-btn:hover {
  border-color: rgb(147 197 253);
  background: rgb(239 246 255);
  color: rgb(37 99 235);
}

.dark .col-back-btn {
  border-color: rgb(55 65 81);
  background: rgb(31 41 55 / 0.85);
  color: rgb(209 213 219);
}

.col-detail-card {
  border: 1px solid rgb(229 231 235 / 0.9);
  border-radius: 1rem;
  background: rgb(255 255 255 / 0.92);
  backdrop-filter: blur(8px);
  box-shadow: 0 4px 18px rgb(15 23 42 / 0.05);
}

.dark .col-detail-card {
  border-color: rgb(55 65 81 / 0.9);
  background: rgb(31 41 55 / 0.9);
}

.col-detail-card--loading {
  padding: 1.5rem;
}

.col-detail-skel__top {
  display: flex;
  gap: 1.5rem;
  align-items: center;
}

.col-detail-skel__cover {
  width: 11rem;
  height: 11rem;
  border-radius: 0.75rem;
  flex-shrink: 0;
}

.col-detail-skel__info {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.col-detail-skel__title {
  height: 2rem;
  width: 45%;
  border-radius: 0.4rem;
}

.col-detail-skel__meta {
  height: 1.1rem;
  width: 28%;
  border-radius: 0.35rem;
}

.col-detail-skel__btns {
  height: 2.1rem;
  width: 12rem;
  border-radius: 0.45rem;
}

.col-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 3.5rem 1.5rem;
  border: 1px dashed rgb(209 213 219);
  border-radius: 1rem;
  background: rgb(255 255 255 / 0.7);
  text-align: center;
}

.dark .col-empty {
  border-color: rgb(75 85 99);
  background: rgb(31 41 55 / 0.65);
}

.col-empty__icon {
  width: 3rem;
  height: 3rem;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  background: rgb(243 232 255);
  color: rgb(147 51 234);
  font-size: 1.35rem;
  font-weight: 700;
  margin-bottom: 0.75rem;
}

.dark .col-empty__icon {
  background: rgb(88 28 135 / 0.5);
  color: rgb(216 180 254);
}

.col-empty__title {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
  color: rgb(17 24 39);
}

.dark .col-empty__title {
  color: rgb(243 244 246);
}

.col-empty__desc {
  margin: 0.35rem 0 0;
  font-size: 0.875rem;
  color: rgb(107 114 128);
}

.col-skel {
  background: linear-gradient(90deg, rgb(229 231 235 / 0.65) 25%, rgb(243 244 246 / 0.9) 50%, rgb(229 231 235 / 0.65) 75%);
  background-size: 200% 100%;
  animation: colShimmer 1.35s infinite linear;
}

.dark .col-skel {
  background: linear-gradient(90deg, rgb(55 65 81 / 0.55) 25%, rgb(75 85 99 / 0.75) 50%, rgb(55 65 81 / 0.55) 75%);
  background-size: 200% 100%;
}

.col-skel--line {
  height: 1rem;
  width: 72%;
  border-radius: 0.3rem;
}

.col-skel--sub {
  height: 0.75rem;
  width: 45%;
  margin-top: 0.5rem;
  border-radius: 0.25rem;
}

@keyframes colShimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}
</style>
