// `orca plugin check` renders the panel once per scenario, each with the plugin's worker on
// a fresh host. Fixture answers keep the check deterministic and offline.
import { defineCheck } from 'orca/testing'
import {
  SAMPLE_PROVIDER,
  sampleBootstrap,
  sampleDetail,
  sampleItems,
  sampleSettings
} from './fixtures'
import type {
  BootstrapPayload,
  ListingItem,
  ListingQuery,
  ListingResult,
  ProviderSettings,
  TranslateResult
} from './types'

const NO_CATALOG_WARNING =
  '没有找到插件市场缓存。请先打开一次 Orca 的「设置 → 插件」页面，让 Orca 拉取插件目录，然后点击「刷新」。'

function translatedItems(): ListingItem[] {
  return sampleItems().map(item =>
    item.key === 'alice.notes'
      ? {
          ...item,
          zhName: '笔记面板',
          zhDesc: '用于快速记笔记的侧栏面板。',
          trSource: 'provider' as const
        }
      : item
  )
}

function browseBootstrap(): BootstrapPayload {
  return sampleBootstrap({ installedCount: 1, cacheCount: 4, provider: SAMPLE_PROVIDER })
}

function browseList(query: ListingQuery): ListingResult {
  const items = translatedItems()
  return {
    items,
    total: items.length,
    page: 1,
    pageSize: query.pageSize ?? 10,
    pageCount: 1,
    totalInCatalog: items.length,
    snapshotAt: 1_700_000_005_000,
    warnings: []
  }
}

function emptyBootstrap(): BootstrapPayload {
  return sampleBootstrap({
    total: 0,
    officialCount: 0,
    communityCount: 0,
    installedCount: 0,
    categories: [],
    catalogs: [],
    snapshotAt: null,
    warnings: [NO_CATALOG_WARNING]
  })
}

function emptyList(): ListingResult {
  return {
    items: [],
    total: 0,
    page: 1,
    pageSize: 10,
    pageCount: 1,
    totalInCatalog: 0,
    snapshotAt: null,
    warnings: [NO_CATALOG_WARNING]
  }
}

export default defineCheck({
  browse: {
    storage: { settings: { provider: 'free', baseUrl: '', model: '' } },
    requests: {
      'market.bootstrap': () => browseBootstrap(),
      'market.home': () => ({ boot: browseBootstrap(), list: browseList({ page: 1, pageSize: 10 }) }),
      'market.list': (query: ListingQuery) => browseList(query),
      'market.translate': (): TranslateResult => ({
        items: [],
        provider: SAMPLE_PROVIDER,
        error: null,
        cacheCount: 4
      }),
      'market.detail': ({ key }) => sampleDetail(key),
      'market.settings.get': (): ProviderSettings => sampleSettings(),
      'market.cache.clear': () => ({ cleared: true })
    }
  },
  free_quota_reached: {
    requests: {
      'market.bootstrap': () => sampleBootstrap({ cacheCount: 0 }),
      'market.home': () => ({
        boot: sampleBootstrap({ cacheCount: 0 }),
        list: { ...browseList({ page: 1, pageSize: 10 }), items: sampleItems(), total: 3 }
      }),
      'market.list': (query: ListingQuery): ListingResult => ({
        ...browseList(query),
        items: sampleItems(),
        total: 3
      }),
      'market.translate': (): TranslateResult => ({
        items: [{ key: 'alice.notes', zhName: null, zhDesc: null, trSource: null }],
        provider: SAMPLE_PROVIDER,
        error: {
          code: 'quota',
          message: '免费机翻今天的额度已用完（MyMemory 匿名额度约 5000 字符/天）。请打开「设置」改用大模型翻译，或明天再试。'
        },
        cacheCount: 0
      }),
      'market.settings.get': (): ProviderSettings => sampleSettings()
    }
  },
  no_catalog: {
    requests: {
      'market.bootstrap': () => emptyBootstrap(),
      'market.home': () => ({ boot: emptyBootstrap(), list: emptyList() }),
      'market.list': (): ListingResult => emptyList(),
      'market.settings.get': (): ProviderSettings => sampleSettings()
    }
  }
})
