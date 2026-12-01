<script setup lang="ts">
import type {
  SteamApiResponse,
  SteamGameItem,
  SteamPersonaState,
} from '~/types/steam'
import dayjs from 'dayjs'
import { t } from '~/logics'

type SortKey = 'playtime' | 'recent' | 'achievements'

const FETCH_TIMEOUT_MS = 15000
const INITIAL_VISIBLE_GAMES = 12
const PAGE_STEP_GAMES = 12

const loading = ref(true)
const refreshing = ref(false)
const data = ref<SteamApiResponse | null>(null)
const sortBy = ref<SortKey>('playtime')
const visibleLimit = ref(INITIAL_VISIBLE_GAMES)
const failedImages = reactive<Record<string, number>>({})

function achievementSortScore(game: SteamGameItem): number {
  const ach = game.achievements
  if (!ach || !ach.supported || ach.total <= 0)
    return -1
  return (ach.unlocked / ach.total) * 10000 + ach.unlocked
}

const sortedGames = computed(() => {
  const games = data.value?.games ?? []
  return [...games].sort((a, b) => {
    if (sortBy.value === 'recent') {
      return b.playtime2WeeksMinutes - a.playtime2WeeksMinutes
        || (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0)
        || b.playtimeForeverMinutes - a.playtimeForeverMinutes
    }
    if (sortBy.value === 'achievements') {
      return achievementSortScore(b) - achievementSortScore(a)
        || b.playtimeForeverMinutes - a.playtimeForeverMinutes
    }
    return b.playtimeForeverMinutes - a.playtimeForeverMinutes
      || b.playtime2WeeksMinutes - a.playtime2WeeksMinutes
  })
})

const visibleGames = computed(() => sortedGames.value.slice(0, visibleLimit.value))

const remainingGamesCount = computed(() =>
  Math.max(0, sortedGames.value.length - visibleGames.value.length),
)

const latestPlayedGame = computed(() => {
  const games = data.value?.games ?? []
  if (games.length === 0)
    return null
  return [...games].sort((a, b) =>
    b.playtime2WeeksMinutes - a.playtime2WeeksMinutes
    || (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0)
    || b.playtimeForeverMinutes - a.playtimeForeverMinutes,
  )[0] ?? null
})

function personaStateLabel(state: SteamPersonaState, hasCurrentGame: boolean): { zh: string, en: string } {
  if (hasCurrentGame)
    return { zh: '正在游玩', en: 'IN-GAME' }
  switch (state) {
    case 'online':
      return { zh: '在线', en: 'ONLINE' }
    case 'busy':
      return { zh: '忙碌', en: 'BUSY' }
    case 'away':
      return { zh: '离开', en: 'AWAY' }
    case 'snooze':
      return { zh: '打盹', en: 'SNOOZE' }
    case 'looking_to_trade':
      return { zh: '想交易', en: 'TRADING' }
    case 'looking_to_play':
      return { zh: '想玩游戏', en: 'LFG' }
    default:
      return { zh: '离线', en: 'OFFLINE' }
  }
}

function personaDotClass(state: SteamPersonaState, hasCurrentGame: boolean) {
  if (hasCurrentGame)
    return 'bg-emerald-500'
  switch (state) {
    case 'online':
    case 'looking_to_play':
    case 'looking_to_trade':
      return 'bg-sky-500'
    case 'busy':
      return 'bg-rose-500'
    case 'away':
    case 'snooze':
      return 'bg-amber-500'
    default:
      return 'bg-neutral-400 dark:bg-neutral-600'
  }
}

function formatPlayedHours(minutes: number): { zh: string, en: string } {
  if (minutes <= 0)
    return { zh: '未游玩', en: '0 hrs played' }
  if (minutes < 60)
    return { zh: `${minutes} 分钟`, en: `${minutes} mins played` }
  const hours = minutes / 60
  const num = hours >= 100
    ? Math.round(hours).toLocaleString('en-US')
    : (Math.round(hours * 10) / 10).toFixed(1)
  return { zh: `${num} 小时`, en: `${num} hrs played` }
}

function formatCompactHours(minutes: number): string {
  if (minutes <= 0)
    return '0h'
  if (minutes < 60)
    return `${minutes}m`
  const hours = minutes / 60
  if (hours >= 100)
    return `${Math.round(hours).toLocaleString('en-US')}h`
  return `${(Math.round(hours * 10) / 10).toFixed(1)}h`
}

function formatShortDate(unixSeconds: number): { zh: string, en: string } {
  const date = dayjs.unix(unixSeconds)
  return {
    zh: date.format('M月D日'),
    en: date.format('MMM D').toUpperCase(),
  }
}

function formatLastPlayed(unixSeconds: number): { zh: string, en: string } {
  const date = dayjs.unix(unixSeconds)
  if (date.year() === dayjs().year()) {
    return {
      zh: date.format('M月D日'),
      en: date.format('MMM D'),
    }
  }
  return {
    zh: date.format('YYYY.MM'),
    en: date.format('MMM YYYY'),
  }
}

function achievementPercent(game: SteamGameItem): number | null {
  const ach = game.achievements
  if (!ach || !ach.supported || ach.total <= 0)
    return null
  return Math.round((ach.unlocked / ach.total) * 100)
}

function formatMemberYear(unixSeconds: number): string {
  return dayjs.unix(unixSeconds).format('YYYY')
}

function formatFetchedAt(isoString: string): string {
  return dayjs(isoString).format('HH:mm')
}

function isPerfectGame(game: SteamGameItem): boolean {
  const ach = game.achievements
  return Boolean(ach && ach.supported && ach.total > 0 && ach.unlocked === ach.total)
}

function gameImageSrc(key: string, primary: string, fallback: string) {
  const stage = failedImages[key] ?? 0
  if (stage === 0)
    return primary
  if (stage === 1 && fallback)
    return fallback
  return ''
}

function gamePosterSrc(key: string, appId: number, headerPrimary: string, headerFallback: string) {
  const stage = failedImages[key] ?? 0
  if (stage === 0)
    return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900.jpg`
  if (stage === 1)
    return headerPrimary
  if (stage === 2 && headerFallback)
    return headerFallback
  return ''
}

function handleGameImageError(key: string) {
  failedImages[key] = (failedImages[key] ?? 0) + 1
}

function handleSimpleImageError(key: string) {
  failedImages[key] = 1
}

async function fetchLiveSteamData(isRefresh = false) {
  if (isRefresh)
    refreshing.value = true
  else
    loading.value = true

  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)

  try {
    const response = await fetch('/api/steam', {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    })

    const contentType = response.headers.get('content-type') || ''
    if (!contentType.includes('application/json')) {
      data.value = {
        status: 'unconfigured',
        fetchedAt: new Date().toISOString(),
        message: 'Steam API endpoint is unavailable in static preview.',
        profile: null,
        overview: null,
        games: [],
        notices: {
          gamesPrivate: false,
          partial: false,
        },
      }
      return
    }

    const payload = await response.json() as SteamApiResponse
    data.value = payload
    visibleLimit.value = INITIAL_VISIBLE_GAMES
  }
  catch (error) {
    const timedOut = error instanceof Error && error.name === 'AbortError'
    data.value = {
      status: 'error',
      fetchedAt: new Date().toISOString(),
      message: timedOut
        ? 'Steam API request timed out.'
        : 'Unable to reach Steam API.',
      profile: null,
      overview: null,
      games: [],
      notices: {
        gamesPrivate: false,
        partial: false,
      },
    }
  }
  finally {
    window.clearTimeout(timer)
    loading.value = false
    refreshing.value = false
  }
}

onMounted(() => {
  void fetchLiveSteamData()
})
</script>

<template>
  <div class="steam-games max-w-280 mx-auto">
    <!-- Loading Skeleton -->
    <div v-if="loading" class="space-y-6" aria-busy="true">
      <div class="border border-base rounded-lg bg-base px-5 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-6">
        <div class="flex items-center gap-4">
          <div class="w-13 h-13 rounded-full bg-[#8882] animate-pulse motion-reduce:animate-none shrink-0" />
          <div class="space-y-2">
            <div class="h-4 w-24 rounded bg-[#8882] animate-pulse motion-reduce:animate-none" />
            <div class="h-3 w-36 rounded bg-[#8882] animate-pulse motion-reduce:animate-none" />
          </div>
        </div>
        <div class="flex items-center gap-7">
          <div v-for="idx in 4" :key="idx" class="space-y-1.5">
            <div class="h-2.5 w-12 rounded bg-[#8882] animate-pulse motion-reduce:animate-none" />
            <div class="h-4 w-10 rounded bg-[#8882] animate-pulse motion-reduce:animate-none" />
          </div>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div
          v-for="idx in 9"
          :key="idx"
          class="border border-base rounded-lg of-hidden bg-base flex items-stretch"
        >
          <div class="w-19 sm:w-20 aspect-[2/3] bg-[#8882] animate-pulse motion-reduce:animate-none shrink-0" />
          <div class="flex-1 p-3 space-y-2.5">
            <div class="h-3.5 w-3/4 rounded bg-[#8882] animate-pulse motion-reduce:animate-none" />
            <div class="h-3 w-1/2 rounded bg-[#8882] animate-pulse motion-reduce:animate-none" />
            <div class="h-3 w-1/3 rounded bg-[#8882] animate-pulse motion-reduce:animate-none" />
          </div>
        </div>
      </div>
    </div>

    <!-- Unconfigured state -->
    <div
      v-else-if="data?.status === 'unconfigured'"
      class="border border-base rounded-lg bg-base p-8 text-center max-w-150 mx-auto space-y-4 slide-enter"
    >
      <div class="font-mono text-xs tracking-[0.14em] uppercase op45">
        STEAM · NOT CONFIGURED
      </div>
      <h2 class="text-base font-medium color-base m-0">
        <I18n zh="尚未配置 Steam 环境变量" en="Steam Environment Variables Not Configured" />
      </h2>
      <p class="text-sm op60 m-0 leading-relaxed">
        <I18n
          zh="请在 Vercel 项目后台或本地 .env.local 中配置 STEAM_API_KEY 与 STEAM_ID。"
          en="Set STEAM_API_KEY and STEAM_ID in Vercel project settings or local .env.local."
        />
      </p>
      <div class="pt-2 flex flex-wrap items-center justify-center gap-3 font-mono text-xs">
        <button
          type="button"
          class="px-3.5 py-1.5 rounded border border-base op65 hover:op100 transition-opacity cursor-pointer"
          @click="fetchLiveSteamData(true)"
        >
          <I18n zh="重新检测" en="RETRY" />
        </button>
      </div>
    </div>

    <!-- Error state -->
    <div
      v-else-if="!data || data.status === 'error'"
      class="border border-base rounded-lg bg-base p-8 text-center max-w-150 mx-auto space-y-4 slide-enter"
    >
      <div class="font-mono text-xs tracking-[0.14em] uppercase op45">
        STEAM · UNAVAILABLE
      </div>
      <h2 class="text-base font-medium color-base m-0">
        <I18n zh="暂时无法拉取 Steam 数据" en="Unable to Load Steam Data" />
      </h2>
      <p v-if="data?.message" class="text-xs font-mono op50 m-0">
        {{ data.message }}
      </p>
      <div class="pt-2 flex flex-wrap items-center justify-center gap-3 font-mono text-xs">
        <button
          type="button"
          class="px-3.5 py-1.5 rounded border border-[#8886] color-base hover:bg-[#8881] transition-colors cursor-pointer"
          @click="fetchLiveSteamData(true)"
        >
          <I18n zh="重试" en="RETRY" />
        </button>
      </div>
    </div>

    <!-- Open Canvas Layout: Floating Cards Directly Over ArtDots (Portfolio Style) -->
    <div v-else class="space-y-6">
      <!-- 1. Floating Profile Summary Card -->
      <section
        v-if="data.profile"
        class="border border-base rounded-lg bg-base px-5 sm:px-6 py-4 sm:py-5 transition-all duration-500 hover:shadow-lg slide-enter"
        style="--enter-stage: 1"
      >
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <!-- Left: Avatar + Name + Level + Status -->
          <div class="flex items-center gap-3.5 min-w-0">
            <div class="relative shrink-0">
              <div class="w-13 h-13 rounded-full p-0.5 border border-[#8885] bg-base">
                <div class="w-full h-full rounded-full of-hidden bg-[#8881] flex items-center justify-center">
                  <img
                    v-if="data.profile.avatar && !failedImages.avatar"
                    :src="data.profile.avatar"
                    :alt="data.profile.personaName"
                    class="w-full h-full object-cover no-preview"
                    loading="lazy"
                    @error="handleSimpleImageError('avatar')"
                  >
                  <span v-else class="i-ri-steam-fill text-xl op60" aria-hidden="true" />
                </div>
              </div>
              <span
                class="absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ring-white dark:ring-[#050505]"
                :class="personaDotClass(data.profile.state, Boolean(data.profile.currentGame))"
                aria-hidden="true"
              />
            </div>

            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <a
                  :href="data.profile.profileUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="font-mono text-base font-semibold color-base truncate hover:underline no-underline! inline-flex items-center gap-1"
                >
                  <span>{{ data.profile.personaName }}</span>
                  <span class="i-ri-arrow-right-up-line text-sm op40" aria-hidden="true" />
                </a>
                <span class="font-mono text-[10px] tracking-[0.1em] uppercase op55 inline-flex items-center gap-1">
                  <span
                    class="w-1.5 h-1.5 rounded-full"
                    :class="[
                      personaDotClass(data.profile.state, Boolean(data.profile.currentGame)),
                      data.profile.currentGame ? 'animate-pulse motion-reduce:animate-none' : '',
                    ]"
                    aria-hidden="true"
                  />
                  <I18n
                    :zh="personaStateLabel(data.profile.state, Boolean(data.profile.currentGame)).zh"
                    :en="personaStateLabel(data.profile.state, Boolean(data.profile.currentGame)).en"
                  />
                </span>
              </div>

              <div class="mt-0.5 font-mono text-[11px] tracking-[0.08em] uppercase op50 flex flex-wrap items-center gap-x-2">
                <span v-if="data.profile.level != null">
                  <I18n :zh="`STEAM 等级 ${data.profile.level}`" :en="`STEAM LEVEL ${data.profile.level}`" />
                </span>
                <span v-if="data.profile.memberSince">
                  <template v-if="data.profile.level != null">· </template>
                  <I18n :zh="`${formatMemberYear(data.profile.memberSince)} 年`" :en="`SINCE ${formatMemberYear(data.profile.memberSince)}`" />
                </span>
              </div>
            </div>
          </div>

          <!-- Center: Horizontal Mono Stats -->
          <div
            v-if="data.overview"
            class="flex flex-wrap items-center gap-x-7 sm:gap-x-9 gap-y-3"
          >
            <div>
              <div class="font-mono text-[10px] tracking-[0.12em] uppercase op45">
                <I18n zh="游戏数" en="GAMES" />
              </div>
              <div class="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-semibold color-base leading-tight">
                {{ data.overview.totalGames.toLocaleString('en-US') }}
              </div>
            </div>

            <div>
              <div class="font-mono text-[10px] tracking-[0.12em] uppercase op45">
                <I18n zh="总时长" en="PLAYTIME" />
              </div>
              <div class="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-semibold color-base leading-tight">
                {{ formatCompactHours(data.overview.totalPlaytimeMinutes) }}
              </div>
            </div>

            <div>
              <div class="font-mono text-[10px] tracking-[0.12em] uppercase op45">
                <I18n zh="近两周" en="PAST 2W" />
              </div>
              <div class="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-semibold color-base leading-tight">
                {{ formatCompactHours(data.overview.recent2WeeksMinutes) }}
              </div>
            </div>

            <div v-if="data.overview.perfectGames > 0">
              <div class="font-mono text-[10px] tracking-[0.12em] uppercase op45">
                <I18n zh="全成就" en="PERFECT" />
              </div>
              <div class="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-semibold color-base leading-tight flex items-center gap-1.5">
                <svg
                  class="w-4 h-4 shrink-0"
                  viewBox="0 0 36 36"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <path
                    d="M12.2 21.8L8.8 33L13.8 30.6L16.8 33.8L18.4 23.2Z"
                    fill="#3B93F7"
                    stroke="#2563EB"
                    stroke-width="1"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M23.8 21.8L27.2 33L22.2 30.6L19.2 33.8L17.6 23.2Z"
                    fill="#2B7DE9"
                    stroke="#1D4ED8"
                    stroke-width="1"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M18.00 3.10 L20.51 5.13 L23.70 4.63 L24.86 7.64 L27.87 8.80 L27.37 11.99 L29.40 14.50 L27.37 17.01 L27.87 20.20 L24.86 21.36 L23.70 24.37 L20.51 23.87 L18.00 25.90 L15.49 23.87 L12.30 24.37 L11.14 21.36 L8.13 20.20 L8.63 17.01 L6.60 14.50 L8.63 11.99 L8.13 8.80 L11.14 7.64 L12.30 4.63 L15.49 5.13 Z"
                    fill="#F5C03C"
                    stroke="#C58616"
                    stroke-width="1"
                    stroke-linejoin="round"
                  />
                  <circle cx="18" cy="14.5" r="7.5" fill="#FDE68A" stroke="#D89820" stroke-width="1" />
                </svg>
                <span>{{ data.overview.perfectGames }}</span>
              </div>
            </div>

            <div v-else-if="data.profile.badgeCount != null">
              <div class="font-mono text-[10px] tracking-[0.12em] uppercase op45">
                <I18n zh="徽章" en="BADGES" />
              </div>
              <div class="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-semibold color-base leading-tight">
                {{ data.profile.badgeCount }}
              </div>
            </div>
          </div>

          <!-- Right: Now Playing or Latest Played -->
          <a
            v-if="data.profile.currentGame"
            :href="data.profile.currentGame.storeUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="group lg:text-right min-w-0 max-w-68 no-underline! text-inherit"
          >
            <div class="font-mono text-[10px] tracking-[0.12em] uppercase text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1.5">
              <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse motion-reduce:animate-none" aria-hidden="true" />
              <I18n zh="正在游玩" en="NOW PLAYING" />
            </div>
            <div class="mt-1 flex items-center lg:justify-end gap-2.5">
              <div class="w-12 h-7 rounded-sm border border-[#8884] bg-[#8881] of-hidden shrink-0">
                <img
                  v-if="gameImageSrc('current', data.profile.currentGame.headerImage, data.profile.currentGame.fallbackHeaderImage)"
                  :src="gameImageSrc('current', data.profile.currentGame.headerImage, data.profile.currentGame.fallbackHeaderImage)"
                  :alt="data.profile.currentGame.name"
                  class="w-full h-full object-cover no-preview"
                  loading="lazy"
                  @error="handleGameImageError('current')"
                >
              </div>
              <span class="font-mono text-xs sm:text-sm color-base truncate group-hover:underline">
                {{ data.profile.currentGame.name }}
              </span>
            </div>
          </a>

          <a
            v-else-if="latestPlayedGame"
            :href="latestPlayedGame.storeUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="group lg:text-right min-w-0 max-w-68 no-underline! text-inherit"
          >
            <div class="font-mono text-[10px] tracking-[0.12em] uppercase op45">
              <I18n zh="最近游玩" en="LATEST" />
              <template v-if="latestPlayedGame.lastPlayedAt">
                ·
                <I18n
                  :zh="formatShortDate(latestPlayedGame.lastPlayedAt).zh"
                  :en="formatShortDate(latestPlayedGame.lastPlayedAt).en"
                />
              </template>
            </div>
            <div class="mt-1 flex items-center lg:justify-end gap-2.5">
              <div class="w-12 h-7 rounded-sm border border-[#8884] bg-[#8881] of-hidden shrink-0">
                <img
                  v-if="gameImageSrc(`latest-${latestPlayedGame.appId}`, latestPlayedGame.headerImage, latestPlayedGame.fallbackHeaderImage)"
                  :src="gameImageSrc(`latest-${latestPlayedGame.appId}`, latestPlayedGame.headerImage, latestPlayedGame.fallbackHeaderImage)"
                  :alt="latestPlayedGame.name"
                  class="w-full h-full object-cover no-preview"
                  loading="lazy"
                  @error="handleGameImageError(`latest-${latestPlayedGame.appId}`)"
                >
              </div>
              <span class="font-mono text-xs sm:text-sm color-base truncate group-hover:underline">
                {{ latestPlayedGame.name }}
              </span>
            </div>
          </a>
        </div>
      </section>

      <!-- Private Notice -->
      <section
        v-if="data.status === 'private' || data.notices.gamesPrivate"
        class="border border-base rounded-lg bg-base p-6 text-sm op65 flex items-start gap-3"
      >
        <span class="i-ri-lock-line text-base shrink-0 mt-0.5" aria-hidden="true" />
        <p class="m-0 leading-relaxed">
          <I18n
            zh="当前 Steam 账号的个人资料或「游戏详情」隐私权限未设为公开，因此无法读取游戏库时长与成就记录。"
            en="This Steam profile or its Game Details privacy setting is not public, so library playtime and achievements are unavailable."
          />
        </p>
      </section>

      <!-- 2. Floating Sort Strip + 3-Column Floating Poster Cards -->
      <section v-else class="space-y-4 slide-enter" style="--enter-stage: 2">
        <!-- Minimal Mono Sort Strip Directly on Canvas -->
        <div class="flex flex-wrap items-center justify-between gap-2 px-0.5 font-mono text-[11px] tracking-[0.08em] uppercase">
          <div class="op45 tabular-nums">
            <I18n
              :zh="`游戏库 · 已游玩 ${data.overview?.playedGames ?? sortedGames.length} 款`"
              :en="`LIBRARY · ${data.overview?.playedGames ?? sortedGames.length} PLAYED`"
            />
          </div>

          <div class="flex items-center gap-4 sm:gap-5">
            <button
              type="button"
              class="transition-opacity cursor-pointer"
              :class="sortBy === 'playtime' ? 'color-base op100 underline underline-offset-4' : 'op40 hover:op80'"
              @click="sortBy = 'playtime'"
            >
              <I18n zh="总时长" en="PLAYTIME" />
            </button>
            <button
              type="button"
              class="transition-opacity cursor-pointer"
              :class="sortBy === 'recent' ? 'color-base op100 underline underline-offset-4' : 'op40 hover:op80'"
              @click="sortBy = 'recent'"
            >
              <I18n zh="两周时长" en="PAST 2W" />
            </button>
            <button
              type="button"
              class="transition-opacity cursor-pointer"
              :class="sortBy === 'achievements' ? 'color-base op100 underline underline-offset-4' : 'op40 hover:op80'"
              @click="sortBy = 'achievements'"
            >
              <I18n zh="成就" en="ACHIEVEMENTS" />
            </button>
          </div>
        </div>

        <!-- 3-Column Portfolio-Style Floating Poster Cards (Compact 2:3 Steam Library Cover) -->
        <div v-if="visibleGames.length > 0" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <a
            v-for="game in visibleGames"
            :key="game.appId"
            :href="game.storeUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="group border border-base rounded-lg of-hidden bg-base relative flex items-stretch transition-all duration-500 hover:scale-101 hover:shadow-xl hover:z-10 no-underline! text-inherit"
          >
            <!-- Left: Compact 2:3 Steam Vertical Poster -->
            <div class="w-19 sm:w-20 aspect-[2/3] self-stretch shrink-0 bg-[#8881] of-hidden border-r border-[#8882]">
              <img
                v-if="gamePosterSrc(`poster-${game.appId}`, game.appId, game.headerImage, game.fallbackHeaderImage)"
                :src="gamePosterSrc(`poster-${game.appId}`, game.appId, game.headerImage, game.fallbackHeaderImage)"
                :alt="game.name"
                class="w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-104 no-preview"
                loading="lazy"
                @error="handleGameImageError(`poster-${game.appId}`)"
              >
              <div v-else class="w-full h-full flex items-center justify-center op30">
                <span class="i-ri-gamepad-line text-2xl" aria-hidden="true" />
              </div>
            </div>

            <!-- Right: Balanced Monospace Metadata Stack -->
            <div class="flex-1 min-w-0 px-3.5 py-2.5 flex flex-col justify-between gap-2">
              <div class="min-w-0">
                <div class="font-mono text-[13px] sm:text-sm font-medium color-base line-clamp-2 leading-snug">
                  {{ game.name }}
                </div>
                <div class="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono tabular-nums text-xs op55 leading-tight">
                  <span>
                    <I18n
                      :zh="formatPlayedHours(game.playtimeForeverMinutes).zh"
                      :en="formatPlayedHours(game.playtimeForeverMinutes).en"
                    />
                  </span>
                  <template v-if="data.profile?.currentGame?.appId === game.appId">
                    <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm border border-emerald-500/50 text-emerald-600 dark:text-emerald-400 text-[10px] leading-none tracking-wider uppercase">
                      <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse motion-reduce:animate-none" aria-hidden="true" />
                      <I18n zh="游玩中" en="IN-GAME" />
                    </span>
                  </template>
                  <template v-else-if="game.playtime2WeeksMinutes > 0">
                    <span class="inline-flex items-center px-1.5 py-0.5 rounded-sm border border-[#8885] text-[10px] leading-none tracking-wider op90">
                      2W · {{ formatCompactHours(game.playtime2WeeksMinutes) }}
                    </span>
                  </template>
                  <template v-else-if="game.lastPlayedAt">
                    <span class="op50" aria-hidden="true">·</span>
                    <span class="text-[11px] op75">
                      <I18n
                        :zh="formatLastPlayed(game.lastPlayedAt).zh"
                        :en="formatLastPlayed(game.lastPlayedAt).en"
                      />
                    </span>
                  </template>
                </div>
              </div>

              <!-- Achievement Row (Balanced Left & Right) -->
              <div class="flex items-center justify-between gap-2 font-mono tabular-nums text-xs leading-none">
                <div class="flex items-center gap-1.5">
                  <template v-if="isPerfectGame(game)">
                    <svg
                      class="w-4.5 h-4.5 shrink-0"
                      viewBox="0 0 36 36"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                      :aria-label="t('全成就', '100% Achievements')"
                    >
                      <path
                        d="M12.2 21.8L8.8 33L13.8 30.6L16.8 33.8L18.4 23.2Z"
                        fill="#3B93F7"
                        stroke="#2563EB"
                        stroke-width="1"
                        stroke-linejoin="round"
                      />
                      <path
                        d="M23.8 21.8L27.2 33L22.2 30.6L19.2 33.8L17.6 23.2Z"
                        fill="#2B7DE9"
                        stroke="#1D4ED8"
                        stroke-width="1"
                        stroke-linejoin="round"
                      />
                      <path
                        d="M18.00 3.10 L20.51 5.13 L23.70 4.63 L24.86 7.64 L27.87 8.80 L27.37 11.99 L29.40 14.50 L27.37 17.01 L27.87 20.20 L24.86 21.36 L23.70 24.37 L20.51 23.87 L18.00 25.90 L15.49 23.87 L12.30 24.37 L11.14 21.36 L8.13 20.20 L8.63 17.01 L6.60 14.50 L8.63 11.99 L8.13 8.80 L11.14 7.64 L12.30 4.63 L15.49 5.13 Z"
                        fill="#F5C03C"
                        stroke="#C58616"
                        stroke-width="1"
                        stroke-linejoin="round"
                      />
                      <circle cx="18" cy="14.5" r="7.5" fill="#FDE68A" stroke="#D89820" stroke-width="1" />
                    </svg>
                    <span class="font-semibold color-base">
                      {{ game.achievements!.unlocked }} / {{ game.achievements!.total }}
                    </span>
                  </template>
                  <template v-else-if="game.achievements?.supported">
                    <span class="i-ri-trophy-line text-[13px] op45 shrink-0" aria-hidden="true" />
                    <span>
                      <span class="color-base op80">{{ game.achievements.unlocked }}</span>
                      <span class="op35"> / {{ game.achievements.total }}</span>
                    </span>
                  </template>
                  <template v-else>
                    <span class="i-ri-trophy-line text-[13px] op25 shrink-0" aria-hidden="true" />
                    <span class="op30">- / -</span>
                  </template>
                </div>

                <span
                  v-if="achievementPercent(game) != null"
                  class="text-[11px]"
                  :class="isPerfectGame(game) ? 'text-amber-600 dark:text-amber-400 font-medium' : 'op35'"
                >
                  {{ achievementPercent(game) }}%
                </span>
              </div>
            </div>
          </a>
        </div>

        <div v-else class="border border-base rounded-lg bg-base py-10 text-center font-mono text-xs op45">
          <I18n zh="游戏库为空" en="NO GAMES FOUND" />
        </div>

        <!-- Load More -->
        <div v-if="remainingGamesCount > 0" class="pt-2 text-center">
          <button
            type="button"
            class="font-mono text-[11px] tracking-[0.1em] uppercase px-4 py-1.5 rounded-md border border-base bg-base op65 hover:op100 hover:shadow transition-all cursor-pointer"
            @click="visibleLimit += PAGE_STEP_GAMES"
          >
            <I18n
              :zh="`展开更多 (+${remainingGamesCount})`"
              :en="`SHOW MORE (+${remainingGamesCount})`"
            />
          </button>
        </div>
      </section>

      <!-- 3. Bottom Meta Directly on Canvas -->
      <div class="pt-1 px-0.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tracking-[0.08em] uppercase op40">
        <span class="tabular-nums">
          <I18n zh="更新于 " en="UPDATED " />{{ formatFetchedAt(data.fetchedAt) }}
        </span>

        <button
          type="button"
          class="inline-flex items-center gap-1 hover:op100 transition-opacity cursor-pointer"
          :disabled="refreshing"
          @click="fetchLiveSteamData(true)"
        >
          <span class="i-ri-refresh-line text-xs" :class="refreshing ? 'animate-spin' : ''" aria-hidden="true" />
          <I18n zh="刷新" en="REFRESH" />
        </button>
      </div>
    </div>
  </div>
</template>
