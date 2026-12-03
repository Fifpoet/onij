<template>
  <PageContent>
    <div v-if="hasQuery" class="min-w-0 py-4 md:py-8">
      <!-- 歌手 & 专辑 并排 -->
      <div class="mb-8 min-w-0">
        <div class="flex flex-col gap-8 md:flex-row md:gap-8">
          <!-- 歌手 -->
          <div class="min-w-0 md:w-1/2">
            <h3 v-if="!isLoading" class="browse-section-title mb-4 border-l-4 border-blue-500 pl-2">歌手</h3>
            <div class="artists-container min-w-0">
              <div v-if="isLoading" class="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
                <div v-for="n in 3" :key="n" class="flex flex-col items-center p-2">
                  <div class="search-skel w-full max-w-[7.5rem] aspect-square rounded-full" />
                  <div class="search-skel mt-2 h-4 w-16 rounded" />
                </div>
              </div>
              <div v-else-if="searchResults.artists.length === 0" class="browse-muted py-4">
                没有找到相关歌手
              </div>
              <div v-else class="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
                <div
                  v-for="artist in searchResults.artists.slice(0, 6)"
                  :key="artist.id"
                  class="search-tile flex min-w-0 flex-col items-center p-2 hover:bg-gray-100/80 dark:hover:bg-gray-700/70 rounded-xl cursor-pointer"
                  @click="goToArtist(artist.id)"
                >
                  <img
                    :src="artist.picUrl || artist.img1v1Url || defaultAvatar"
                    :alt="artist.name"
                    class="w-full max-w-[7.5rem] aspect-square rounded-full object-cover shadow-sm"
                  >
                  <div class="mt-2 w-full min-w-0 text-center">
                    <div class="font-bold text-sm md:text-lg truncate">{{ artist.name }}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- 专辑 -->
          <div class="min-w-0 md:w-1/2">
            <h3 v-if="!isLoading" class="browse-section-title mb-4 border-l-4 border-green-500 pl-2">专辑</h3>
            <div class="albums-container min-w-0">
              <div v-if="isLoading" class="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
                <div v-for="n in 3" :key="n" class="p-2">
                  <div class="search-skel w-full aspect-square rounded-lg" />
                  <div class="search-skel mx-auto mt-2 h-4 w-3/4 rounded" />
                </div>
              </div>
              <div v-else-if="searchResults.albums.length === 0" class="browse-muted py-4">
                没有找到相关专辑
              </div>
              <div v-else class="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
                <div
                  v-for="album in searchResults.albums"
                  :key="album.id"
                  class="search-tile min-w-0 p-2 hover:bg-gray-100/80 dark:hover:bg-gray-700/70 rounded-xl cursor-pointer"
                  @click="goToAlbum(album.id)"
                >
                  <img
                    :src="album.picUrl || defaultAlbumCover"
                    :alt="album.name"
                    class="w-full aspect-square object-cover rounded-lg shadow-sm"
                  >
                  <div class="mt-2 min-w-0 text-center">
                    <div class="font-bold text-sm md:text-lg truncate">{{ album.name }}</div>
                    <div
                      class="block truncate text-xs text-gray-500 hover:text-blue-500 hover:underline md:text-base"
                      @click.stop="goToArtist(album.artist.id)"
                    >
                      {{ album.artist.name }}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 合集 -->
      <div class="mb-8 min-w-0">
        <h3 v-if="!isLoading" class="browse-section-title mb-4 border-l-4 border-purple-500 pl-2">合集</h3>
        <div class="collections-container min-w-0">
          <div v-if="isLoading"></div>
          <div v-else-if="searchResults.collections.length === 0" class="browse-muted py-4">
            没有找到相关合集
          </div>
          <div
            v-else
            class="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4"
          >
            <div
              v-for="col in searchResults.collections"
              :key="col.id"
              class="min-w-0 p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded cursor-pointer"
              @click="goToCollection(col.id)"
            >
              <img
                :src="col.cover_url || defaultAlbumCover"
                :alt="col.name"
                class="w-full aspect-square object-cover rounded"
              >
              <div class="mt-2 min-w-0 text-center">
                <div class="font-bold text-sm md:text-lg truncate">{{ col.name }}</div>
                <div class="text-xs text-gray-500 md:text-base">{{ col.song_count }} 首</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 单曲 -->
      <div class="mb-8 min-w-0">
        <h3 v-if="!isLoading" class="browse-section-title mb-4 border-l-4 border-red-500 pl-2">单曲</h3>
        <div class="songs-container min-w-0">
          <div v-if="isLoading"></div>
          <div v-else-if="searchResults.songDetails.length === 0" class="browse-muted py-4">
            没有找到相关单曲
          </div>
          <div
            v-else
            class="flex min-w-0 flex-col md:grid md:grid-cols-2 md:gap-3 lg:grid-cols-3 lg:gap-4"
          >
            <div
              v-for="song in viewSongs"
              :key="song.id"
              class="min-w-0 w-full"
            >
              <SongItem :song="song" variant="browse" />
            </div>
          </div>
        </div>
      </div>
    </div>
  </PageContent>
</template>

<script setup lang="ts">
import PageContent from '@/components/layout/PageContent.vue'
import { useRoute } from 'vue-router'
import {router} from "@/router.ts";
import { onMounted, reactive, watch, computed, ref } from 'vue'
import { useSearch } from '@/composables/searchMusic'
import type { SongSearchItem, AlbumSearchItem, ArtistSearchItem } from '@/api/netease/search'
import { getSongDetail } from '@/api/netease/search'
import type { SongDetail } from '@/api/netease/result'
import SongItem from '@/components/music/MusicListItem.vue'
import type { ViewMusicListItem } from '@/api/view/music'
import { ListCollections, type CollectionDTO } from '@/api/collection'

const route = useRoute()
const { searchValue, handleSearch } = useSearch()
const hasQuery = computed(() => Boolean(String(route.query.q ?? '').trim()))

// 默认图片
const defaultAvatar = 'https://p1.music.126.net/VnZiScyynLG7atLIZ2YPkw==/18686200114669622.jpg'
const defaultAlbumCover = 'https://p1.music.126.net/6y-UleORITEDbvrOLV0Q8A==/5639395138885805.jpg'

// 加载状态
const isLoading = ref(false)

// 搜索结果
const searchResults = reactive({
  songs: [] as SongSearchItem[],
  albums: [] as AlbumSearchItem[],
  artists: [] as ArtistSearchItem[],
  songDetails: [] as SongDetail[],
  collections: [] as CollectionDTO[],
})

// 将歌曲详情转换为通用列表项结构，供 MusicListItem 使用
const viewSongs = computed<ViewMusicListItem[]>(() => {
  return searchResults.songDetails.map((detail) => {
    return {
      id: detail.id,
      name: detail.name,
      time_long: detail.dt / 1000,
      album_id: detail.al.id,
      album_name: detail.al.name,
      cover_file_url: detail.al.picUrl,
      artists: detail.ar.map(artist => ({
        artist_id: artist.id,
        artist_name: artist.name,
      })),
    }
  })
})

// 跳转到专辑详情页
const goToAlbum = (albumId: number) => {
  router.push(`/album?id=${albumId}`)
}

// 跳转到歌手详情页
const goToArtist = (artistId: number) => {
  router.push(`/artist?ids=${artistId}`)
}

const goToCollection = (id: string) => {
  router.push({ path: '/collection', query: { id } })
}

// 执行搜索
const performSearch = async (keywords: string) => {
  if (!keywords.trim()) return

  isLoading.value = true
  
  // 清空之前的结果
  searchResults.songs = []
  searchResults.albums = []
  searchResults.artists = []
  searchResults.songDetails = []
  searchResults.collections = []

  try {
    const [results, colResp] = await Promise.all([
      handleSearch([1, 10, 100], 0, 20),
      ListCollections(keywords).catch(() => ({ items: [] as CollectionDTO[] })),
    ])
    searchResults.collections = colResp.items ?? []
    const allSongIds: number[] = []
    
    results?.forEach(res => {
      if (res.result.songs) {
        searchResults.songs = res.result.songs
        // 提取所有歌曲的 id
        const ids = res.result.songs.map(song => song.id)
        allSongIds.push(...ids)
      }
      if (res.result.albums) {
        searchResults.albums = res.result.albums.filter(album => album.artist.albumSize > 10 || album.artist.musicSize > 10)
      }
      if (res.result.artists) {
        searchResults.artists = res.result.artists.filter(artist => artist.albumSize > 10 || artist.musicSize > 10)
      }
    })

    // 如果有歌曲ID，调用详情接口
    if (allSongIds.length > 0) {
      try {
        const detailResponse = await getSongDetail(allSongIds)
        if (detailResponse.code === 200 && detailResponse.songs) {
          searchResults.songDetails = detailResponse.songs
        }
      } catch (error) {
        console.error('获取歌曲详情出错:', error)
      }
    }
  } catch (error) {
    console.error('搜索出错:', error)
  } finally {
    isLoading.value = false
  }
}

watch(
    () => route.query.q,
    (newQuery) => {
      if (newQuery) {
        searchValue.value = newQuery as string
        performSearch(newQuery as string)
      }
    }
)

onMounted(() => {
  if (route.query.q) {
    searchValue.value = route.query.q as string
    performSearch(route.query.q as string)
  }
})
</script>

<style scoped>
.artists-container,
.albums-container,
.songs-container,
.collections-container {
  min-height: 200px;
}

.search-tile {
  transition: transform 0.18s ease, background-color 0.18s ease;
}

.search-tile:hover {
  transform: translateY(-2px);
}

.search-skel {
  background: linear-gradient(90deg, rgb(229 231 235 / 0.65) 25%, rgb(243 244 246 / 0.9) 50%, rgb(229 231 235 / 0.65) 75%);
  background-size: 200% 100%;
  animation: searchShimmer 1.35s infinite linear;
}

.dark .search-skel {
  background: linear-gradient(90deg, rgb(55 65 81 / 0.55) 25%, rgb(75 85 99 / 0.75) 50%, rgb(55 65 81 / 0.55) 75%);
  background-size: 200% 100%;
}

@keyframes searchShimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}
</style>
