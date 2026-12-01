export type SteamPersonaState
  = | 'offline'
    | 'online'
    | 'busy'
    | 'away'
    | 'snooze'
    | 'looking_to_trade'
    | 'looking_to_play'

export interface SteamCurrentGame {
  appId: number
  name: string
  headerImage: string
  fallbackHeaderImage: string
  storeUrl: string
}

export interface SteamProfile {
  steamId: string
  personaName: string
  realName: string | null
  profileUrl: string
  avatar: string
  level: number | null
  badgeCount: number | null
  xp: number | null
  memberSince: number | null
  countryCode: string | null
  state: SteamPersonaState
  stateCode: number
  isPublic: boolean
  lastLogoff: number | null
  currentGame: SteamCurrentGame | null
}

export interface SteamAchievementSummary {
  unlocked: number
  total: number
  supported: boolean
}

export interface SteamGameItem {
  appId: number
  name: string
  playtimeForeverMinutes: number
  playtime2WeeksMinutes: number
  lastPlayedAt: number | null
  headerImage: string
  fallbackHeaderImage: string
  storeUrl: string
  achievements: SteamAchievementSummary | null
}

export interface SteamOverview {
  totalGames: number
  playedGames: number
  totalPlaytimeMinutes: number
  recent2WeeksMinutes: number
  perfectGames: number
}

export interface SteamNotices {
  gamesPrivate: boolean
  partial: boolean
}

export interface SteamApiResponse {
  status: 'ok' | 'unconfigured' | 'private' | 'error'
  fetchedAt: string
  message?: string
  profile: SteamProfile | null
  overview: SteamOverview | null
  games: SteamGameItem[]
  notices: SteamNotices
}
