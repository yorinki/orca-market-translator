export type TrSource = 'curated' | 'native' | 'provider' | null

export type ListingFilter = 'all' | 'official' | 'community' | 'installed'

export type ListingSort = 'popular' | 'name' | 'updated'

export type ProviderId = 'free' | 'deepseek' | 'zhipu' | 'qwen' | 'siliconflow' | 'ollama' | 'custom'

export type ProviderKind = 'free' | 'llm'

export type ProviderPreset = {
  id: ProviderId
  label: string
  kind: ProviderKind
  baseUrl: string
  model: string
  /** An API key is required for a useful experience. */
  needsKey: boolean
  /** The key field may be left empty (local services). */
  keyOptional: boolean
  note: string
}

export type ProviderSummary = {
  id: ProviderId
  label: string
  kind: ProviderKind
  baseUrl: string
  model: string
  hasKey: boolean
  /** Configured well enough to attempt a translation. */
  canTranslate: boolean
  summary: string
}

export type ProviderSettings = {
  provider: ProviderId
  baseUrl: string
  model: string
  hasKey: boolean
  presets: ProviderPreset[]
}

export type ProviderSettingsInput = {
  provider: ProviderId
  baseUrl?: string
  model?: string
  /** Omitted or blank keeps the stored key; `null` clears it. */
  apiKey?: string | null
}

export type SettingsTestResult = {
  ok: boolean
  sample: string | null
  error: string | null
  provider: ProviderSummary
}

export type CategoryCount = {
  key: string
  label: string
  count: number
}

export type CatalogSummary = {
  id: string
  name: string
  official: boolean
  pluginCount: number
  fetchedAt: number | null
  sourceUrl: string
}

export type BootstrapPayload = {
  total: number
  officialCount: number
  communityCount: number
  installedCount: number
  categories: CategoryCount[]
  catalogs: CatalogSummary[]
  provider: ProviderSummary
  cacheCount: number
  snapshotAt: number | null
  recommendedPageSize: number
  warnings: string[]
}

export type ListingItem = {
  key: string
  name: string
  description: string
  zhName: string | null
  zhDesc: string | null
  trSource: TrSource
  official: boolean
  version: string
  groups: string[]
  groupLabels: string[]
  updatedAt: number | null
  installs: number
  license: string | null
  minimumOrca: string | null
  catalogId: string
  catalogName: string
  repositoryUrl: string | null
  installed: boolean
  installedVersion: string | null
  updateAvailable: boolean
}

export type ContributeSummary = {
  kind: string
  kindLabel: string
  name: string
  detail: string | null
}

export type DetailPayload = ListingItem & {
  releaseName: string
  releaseCount: number
  contributes: ContributeSummary[]
  capabilities: string[]
  capabilityLabels: string[]
  sourceKind: string
  sourceLabel: string
  alsoInCatalogs: string[]
}

export type ListingQuery = {
  query?: string
  group?: string
  filter?: ListingFilter
  sort?: ListingSort
  page?: number
  pageSize?: number
}

export type ListingResult = {
  items: ListingItem[]
  total: number
  page: number
  pageSize: number
  pageCount: number
  totalInCatalog: number
  snapshotAt: number | null
  warnings: string[]
}

export type HomePayload = {
  boot: BootstrapPayload
  list: ListingResult
}

export type TranslateInput = {
  keys: string[]
  force?: boolean
}

export type TranslatedItem = {
  key: string
  zhName: string | null
  zhDesc: string | null
  trSource: TrSource
}

export type TranslateResult = {
  items: TranslatedItem[]
  provider: ProviderSummary
  error: { code: string; message: string } | null
  cacheCount: number
}

export type InstallInput = {
  key: string
  catalogId?: string
  approve?: string
  update?: boolean
}

export type InstallResult = {
  ok: boolean
  status: 'installed' | 'updated' | 'needs_approval' | 'error'
  message: string
  approvalFingerprint: string | null
  installedVersion: string | null
  key: string
}
