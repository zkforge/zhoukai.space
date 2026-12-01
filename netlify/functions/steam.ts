import type {
  SteamAchievementSummary,
  SteamApiResponse,
  SteamGameItem,
  SteamPersonaState,
  SteamProfile,
} from '../../src/types/steam'

const STEAM_API_BASE = 'https://api.steampowered.com'
const CORE_TIMEOUT_MS = 8000
const ACHIEVEMENT_COUNT_TIMEOUT_MS = 6000
const PREFETCH_ACHIEVEMENT_GAMES = 20
const PREFETCH_CONCURRENCY = 6

interface FetchResult<T> {
  ok: boolean
  status: number
  data?: T
  timedOut?: boolean
  rateLimited?: boolean
}

interface RawPlayerSummary {
  steamid: string
  personaname?: string
  realname?: string
  profileurl?: string
  avatarfull?: string
  avatarmedium?: string
  personastate?: number
  communityvisibilitystate?: number
  lastlogoff?: number
  timecreated?: number
  loccountrycode?: string
  gameid?: string
  gameextrainfo?: string
}

interface RawBadgesResponse {
  player_level?: number
  player_xp?: number
  badges?: unknown[]
}

interface RawOwnedGame {
  appid: number
  name?: string
  playtime_forever?: number
  playtime_2weeks?: number
  rtime_last_played?: number
}

interface RawRecentGame {
  appid: number
  name?: string
  playtime_forever?: number
  playtime_2weeks?: number
}

interface RawPlayerAchievement {
  achieved?: number
}

function mapPersonaState(code: number | undefined): SteamPersonaState {
  switch (code) {
    case 1:
      return 'online'
    case 2:
      return 'busy'
    case 3:
      return 'away'
    case 4:
      return 'snooze'
    case 5:
      return 'looking_to_trade'
    case 6:
      return 'looking_to_play'
    default:
      return 'offline'
  }
}

function buildGameMedia(appId: number) {
  return {
    headerImage: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`,
    fallbackHeaderImage: `https://cdn.akamai.steamstatic.com/steam/apps/${appId}/header.jpg`,
    storeUrl: `https://store.steampowered.com/app/${appId}`,
  }
}

async function fetchSteamJson<T>(
  path: string,
  params: Record<string, string | number>,
  timeoutMs: number,
): Promise<FetchResult<T>> {
  const url = new URL(`${STEAM_API_BASE}${path}`)
  for (const [key, value] of Object.entries(params))
    url.searchParams.set(key, String(value))

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    })

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        rateLimited: response.status === 429,
      }
    }

    const data = await response.json() as T
    return {
      ok: true,
      status: response.status,
      data,
    }
  }
  catch (error) {
    const timedOut = error instanceof Error && error.name === 'AbortError'
    return {
      ok: false,
      status: 0,
      timedOut,
    }
  }
  finally {
    clearTimeout(timer)
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0)
    return []

  const results: R[] = Array.from({ length: items.length })
  let cursor = 0

  async function run() {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await worker(items[index])
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => run(),
  )
  await Promise.all(workers)
  return results
}

function emptyPayload(
  status: SteamApiResponse['status'],
  message?: string,
): SteamApiResponse {
  return {
    status,
    fetchedAt: new Date().toISOString(),
    ...(message ? { message } : {}),
    profile: null,
    overview: null,
    games: [],
    notices: {
      gamesPrivate: false,
      partial: false,
    },
  }
}

function toGameItem(
  game: RawOwnedGame | RawRecentGame,
  fallback2Weeks = 0,
  fallbackLastPlayed: number | null = null,
): SteamGameItem {
  const lastPlayedRaw = 'rtime_last_played' in game && typeof game.rtime_last_played === 'number' && game.rtime_last_played > 0
    ? game.rtime_last_played
    : fallbackLastPlayed

  const twoWeeks = typeof game.playtime_2weeks === 'number'
    ? Math.max(0, game.playtime_2weeks)
    : Math.max(0, fallback2Weeks)

  return {
    appId: game.appid,
    name: game.name?.trim() || `App ${game.appid}`,
    playtimeForeverMinutes: Math.max(0, Number(game.playtime_forever) || 0),
    playtime2WeeksMinutes: twoWeeks,
    lastPlayedAt: lastPlayedRaw,
    achievements: null,
    ...buildGameMedia(game.appid),
  }
}

async function fetchAchievementSummaryOnly(
  apiKey: string,
  steamId: string,
  appId: number,
): Promise<SteamAchievementSummary | null> {
  const res = await fetchSteamJson<{
    playerstats?: {
      success?: boolean
      achievements?: RawPlayerAchievement[]
    }
  }>('/ISteamUserStats/GetPlayerAchievements/v0001/', {
    key: apiKey,
    steamid: steamId,
    appid: appId,
  }, ACHIEVEMENT_COUNT_TIMEOUT_MS)

  if (!res.ok) {
    if (res.status === 400)
      return { unlocked: 0, total: 0, supported: false }
    return null
  }

  const list = res.data?.playerstats?.achievements
  if (!Array.isArray(list) || list.length === 0)
    return { unlocked: 0, total: 0, supported: false }

  const unlocked = list.filter(item => item.achieved === 1).length
  return {
    unlocked,
    total: list.length,
    supported: true,
  }
}

export async function fetchSteamSnapshot(
  apiKeyRaw: string | undefined,
  steamIdRaw: string | undefined,
): Promise<{ payload: SteamApiResponse, cacheControl: string }> {
  const apiKey = apiKeyRaw?.trim()
  const steamId = steamIdRaw?.trim()

  if (!apiKey || !steamId) {
    return {
      payload: emptyPayload('unconfigured', 'STEAM_API_KEY or STEAM_ID is not configured.'),
      cacheControl: 'no-store',
    }
  }

  if (!/^\d{17}$/.test(steamId)) {
    return {
      payload: emptyPayload('error', 'STEAM_ID must be a 17-digit SteamID64.'),
      cacheControl: 'no-store',
    }
  }

  const [summaryRes, ownedRes, recentRes, badgesRes] = await Promise.all([
    fetchSteamJson<{ response?: { players?: RawPlayerSummary[] } }>(
      '/ISteamUser/GetPlayerSummaries/v0002/',
      { key: apiKey, steamids: steamId },
      CORE_TIMEOUT_MS,
    ),
    fetchSteamJson<{ response?: { game_count?: number, games?: RawOwnedGame[] } }>(
      '/IPlayerService/GetOwnedGames/v0001/',
      {
        key: apiKey,
        steamid: steamId,
        include_appinfo: 1,
        include_played_free_games: 1,
        format: 'json',
      },
      CORE_TIMEOUT_MS,
    ),
    fetchSteamJson<{ response?: { total_count?: number, games?: RawRecentGame[] } }>(
      '/IPlayerService/GetRecentlyPlayedGames/v0001/',
      {
        key: apiKey,
        steamid: steamId,
        count: 20,
        format: 'json',
      },
      CORE_TIMEOUT_MS,
    ),
    fetchSteamJson<{ response?: RawBadgesResponse }>(
      '/IPlayerService/GetBadges/v1/',
      { key: apiKey, steamid: steamId },
      CORE_TIMEOUT_MS,
    ),
  ])

  if (!summaryRes.ok) {
    const message = summaryRes.rateLimited
      ? 'Steam API rate limit exceeded. Please retry later.'
      : summaryRes.status === 403
        ? 'Steam API key was rejected (403 Forbidden). Please check STEAM_API_KEY.'
        : summaryRes.timedOut
          ? 'Steam API request timed out.'
          : 'Unable to fetch Steam profile.'

    return {
      payload: emptyPayload('error', message),
      cacheControl: 'public, s-maxage=30, stale-while-revalidate=60',
    }
  }

  const player = summaryRes.data?.response?.players?.[0]
  if (!player) {
    return {
      payload: emptyPayload('error', 'Steam profile not found for the configured STEAM_ID.'),
      cacheControl: 'public, s-maxage=60, stale-while-revalidate=120',
    }
  }

  const badges = badgesRes.ok ? badgesRes.data?.response : undefined

  const currentAppId = player.gameid ? Number.parseInt(player.gameid, 10) : Number.NaN
  const profile: SteamProfile = {
    steamId: player.steamid,
    personaName: player.personaname || 'Steam User',
    realName: player.realname?.trim() || null,
    profileUrl: player.profileurl || `https://steamcommunity.com/profiles/${player.steamid}`,
    avatar: player.avatarfull || player.avatarmedium || '',
    level: typeof badges?.player_level === 'number' ? badges.player_level : null,
    badgeCount: Array.isArray(badges?.badges) ? badges.badges.length : null,
    xp: typeof badges?.player_xp === 'number' ? badges.player_xp : null,
    memberSince: typeof player.timecreated === 'number' && player.timecreated > 0 ? player.timecreated : null,
    countryCode: player.loccountrycode?.trim() || null,
    state: mapPersonaState(player.personastate),
    stateCode: player.personastate ?? 0,
    isPublic: player.communityvisibilitystate === 3,
    lastLogoff: typeof player.lastlogoff === 'number' && player.lastlogoff > 0 ? player.lastlogoff : null,
    currentGame: Number.isFinite(currentAppId) && currentAppId > 0
      ? {
          appId: currentAppId,
          name: player.gameextrainfo?.trim() || `App ${currentAppId}`,
          ...buildGameMedia(currentAppId),
        }
      : null,
  }

  if (!profile.isPublic) {
    return {
      payload: {
        status: 'private',
        fetchedAt: new Date().toISOString(),
        message: 'Steam profile is not public.',
        profile,
        overview: null,
        games: [],
        notices: {
          gamesPrivate: true,
          partial: false,
        },
      },
      cacheControl: 'public, s-maxage=120, stale-while-revalidate=300',
    }
  }

  const ownedPayload = ownedRes.ok ? ownedRes.data?.response : undefined
  const ownedGamesRaw = ownedPayload?.games
  const hasOwnedGames = Array.isArray(ownedGamesRaw) && ownedGamesRaw.length > 0
  const gamesPrivate = !ownedRes.ok || (ownedPayload?.game_count == null && !hasOwnedGames)

  const recentGamesRaw = recentRes.ok ? (recentRes.data?.response?.games ?? []) : []
  const recent2WeeksMap = new Map<number, number>()
  for (const recent of recentGamesRaw) {
    if (typeof recent.playtime_2weeks === 'number' && recent.playtime_2weeks > 0)
      recent2WeeksMap.set(recent.appid, recent.playtime_2weeks)
  }

  const gamesMap = new Map<number, SteamGameItem>()
  for (const raw of ownedGamesRaw ?? []) {
    const item = toGameItem(raw, recent2WeeksMap.get(raw.appid) ?? 0)
    gamesMap.set(item.appId, item)
  }

  for (const raw of recentGamesRaw) {
    if (!gamesMap.has(raw.appid)) {
      const item = toGameItem(raw, raw.playtime_2weeks ?? 0)
      gamesMap.set(item.appId, item)
    }
  }

  const games = Array.from(gamesMap.values()).sort((a, b) =>
    b.playtimeForeverMinutes - a.playtimeForeverMinutes
    || b.playtime2WeeksMinutes - a.playtime2WeeksMinutes
    || (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0),
  )

  let partial = !ownedRes.ok || !recentRes.ok

  // Lightweight prefetch of unlocked/total counts for recently played + top played games.
  if (!gamesPrivate && games.length > 0) {
    const priorityIds: number[] = []
    const seen = new Set<number>()

    for (const game of games) {
      if (game.playtime2WeeksMinutes > 0 && !seen.has(game.appId)) {
        seen.add(game.appId)
        priorityIds.push(game.appId)
      }
      if (priorityIds.length >= PREFETCH_ACHIEVEMENT_GAMES)
        break
    }

    for (const game of games) {
      if (priorityIds.length >= PREFETCH_ACHIEVEMENT_GAMES)
        break
      if (game.playtimeForeverMinutes <= 0 || seen.has(game.appId))
        continue
      seen.add(game.appId)
      priorityIds.push(game.appId)
    }

    const summaries = await mapWithConcurrency(
      priorityIds,
      PREFETCH_CONCURRENCY,
      async appId => ({
        appId,
        summary: await fetchAchievementSummaryOnly(apiKey, steamId, appId),
      }),
    )

    let failedPrefetch = 0
    for (const { appId, summary } of summaries) {
      const target = gamesMap.get(appId)
      if (!target)
        continue
      if (summary)
        target.achievements = summary
      else
        failedPrefetch += 1
    }
    if (failedPrefetch === priorityIds.length && priorityIds.length > 0)
      partial = true
  }

  const totalPlaytimeMinutes = games.reduce((sum, game) => sum + game.playtimeForeverMinutes, 0)
  const playedGames = games.filter(game => game.playtimeForeverMinutes > 0).length
  const recent2WeeksMinutes = games.reduce((sum, game) => sum + game.playtime2WeeksMinutes, 0)
  const perfectGames = games.filter(game =>
    game.achievements?.supported && game.achievements.total > 0 && game.achievements.unlocked === game.achievements.total,
  ).length

  const overview = gamesPrivate
    ? null
    : {
        totalGames: ownedPayload?.game_count ?? games.length,
        playedGames,
        totalPlaytimeMinutes,
        recent2WeeksMinutes,
        perfectGames,
      }

  return {
    payload: {
      status: 'ok',
      fetchedAt: new Date().toISOString(),
      profile,
      overview,
      games: gamesPrivate ? [] : games,
      notices: {
        gamesPrivate,
        partial,
      },
    },
    cacheControl: partial
      ? 'public, s-maxage=60, stale-while-revalidate=180'
      : 'public, s-maxage=120, stale-while-revalidate=300',
  }
}

export default async function handler(req: Request): Promise<Response> {
  const method = req.method.toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response(JSON.stringify({ status: 'error', message: 'Method not allowed' }), {
      status: 405,
      headers: {
        'Allow': 'GET, HEAD',
        'Content-Type': 'application/json; charset=utf-8',
      },
    })
  }

  const { payload, cacheControl } = await fetchSteamSnapshot(
    process.env.STEAM_API_KEY,
    process.env.STEAM_ID,
  )

  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheControl === 'no-store'
      ? 'no-store'
      : 'public, max-age=0, must-revalidate',
  }

  if (cacheControl !== 'no-store')
    headers['Netlify-CDN-Cache-Control'] = `${cacheControl}, durable`

  return new Response(method === 'HEAD' ? null : JSON.stringify(payload), {
    status: 200,
    headers,
  })
}
