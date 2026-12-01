<script lang="ts">
import { formatDate, t } from '~/logics'

interface CachedStars {
  count: number
  updatedAt: number
}

const STARS_STORAGE_KEY = 'zhoukai-github-stars'
const STARS_CACHE_TTL = 10 * 60 * 1000
const STARS_FETCH_TIMEOUT = 5000

const memoryStarCache = new Map<string, CachedStars>()

function readStoredStarCache(): Record<string, CachedStars> {
  try {
    const raw = localStorage.getItem(STARS_STORAGE_KEY)
    if (!raw)
      return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  }
  catch {
    return {}
  }
}
</script>

<script setup lang="ts">
const { frontmatter, video, date } = defineProps({
  frontmatter: {
    type: Object,
    required: true,
  },
  video: {
    type: String,
  },
  date: {
    type: String,
    required: true,
  },
})

const githubRepo = computed(() => /^https:\/\/github\.com\/([^/]+\/[^/#?]+)\/?$/.exec(frontmatter.link ?? '')?.[1])

const initialCached = githubRepo.value ? memoryStarCache.get(githubRepo.value) : undefined
const stars = ref<number | undefined>(initialCached?.count)
const loading = ref(Boolean(githubRepo.value) && stars.value == null)

const starsLabel = computed(() => {
  if (stars.value != null)
    return `${stars.value} GitHub stars`
  if (loading.value)
    return t('正在获取 GitHub star 数', 'Loading GitHub stars')
  return t('暂未拉取到 GitHub star 数', 'GitHub stars unavailable')
})

onMounted(async () => {
  const repo = githubRepo.value
  if (!repo)
    return

  let cached = memoryStarCache.get(repo)
  if (!cached) {
    const stored = readStoredStarCache()[repo]
    if (stored && typeof stored.count === 'number' && typeof stored.updatedAt === 'number') {
      cached = stored
      memoryStarCache.set(repo, stored)
    }
  }

  if (cached) {
    stars.value = cached.count
    loading.value = false
    if (Date.now() - cached.updatedAt < STARS_CACHE_TTL)
      return
  }

  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), STARS_FETCH_TIMEOUT)

  try {
    const response = await fetch(`https://api.github.com/repos/${repo}`, {
      signal: controller.signal,
    })
    if (response.ok) {
      const repoData = await response.json()
      if (typeof repoData.stargazers_count === 'number') {
        const entry: CachedStars = { count: repoData.stargazers_count, updatedAt: Date.now() }
        stars.value = entry.count
        memoryStarCache.set(repo, entry)
        try {
          const stored = readStoredStarCache()
          stored[repo] = entry
          localStorage.setItem(STARS_STORAGE_KEY, JSON.stringify(stored))
        }
        catch {
          // Ignore storage errors (e.g. private browsing or quota limits).
        }
      }
    }
  }
  catch {
    // Keep cached count if available, otherwise show the unavailable state.
  }
  finally {
    window.clearTimeout(timer)
    loading.value = false
  }
})
</script>

<template>
  <div>
    <a
      border="~ base rounded-lg" block of-hidden
      class="group"
      hover="scale-101 shadow-xl z-10" transition-all duration-500 bg-base relative
      :href="frontmatter.link"
      target="_blank"
      rel="noopener noreferrer"
    >
      <video
        v-if="video"
        :src="video"
        w-full autoplay loop muted playsinline border="b base"
      />

      <div class="prose prose-sm p4 m0 pb3">
        <slot />
        <div flex="~ items-center justify-between gap-3" text-sm pt2>
          <span op50>
            <I18n :zh="formatDate(date, false, 'zh')" :en="formatDate(date, false)" />
          </span>
          <span
            v-if="githubRepo"
            class="inline-flex items-center gap-1.5 rounded-full px2 py0.5 text-xs text-gray-600 dark:text-gray-400 bg-gray-100 dark:bg-gray-800"
            :aria-busy="loading || undefined"
            :aria-label="starsLabel"
            :title="starsLabel"
          >
            <span
              class="i-ri-star-fill text-[#EAC54F]"
              :class="loading ? 'op50 animate-pulse motion-reduce:animate-none' : stars == null ? 'op40' : ''"
              aria-hidden="true"
            />
            <span
              v-if="loading"
              class="inline-flex h-4 w-6 items-center"
              aria-hidden="true"
            >
              <span class="h-2 w-full rounded-full bg-gray-300 dark:bg-gray-600 animate-pulse motion-reduce:animate-none" />
            </span>
            <span v-else-if="stars != null" font-mono tabular-nums>{{ stars.toLocaleString('en-US') }}</span>
            <span v-else font-mono op60 aria-hidden="true">--</span>
          </span>
        </div>
      </div>
    </a>
  </div>
</template>
