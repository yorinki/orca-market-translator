// Test and check fixtures: a tiny fake Orca data folder and sample marketplace payloads.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { JsonValue, OrcaWorkerApi } from 'orca/worker'
import type {
  BootstrapPayload,
  DetailPayload,
  ListingItem,
  ProviderPreset,
  ProviderSettings
} from './types'

export const SAMPLE_SNAPSHOT_OFFICIAL = {
  schemaVersion: 2,
  sourceId: 'off1',
  source: { kind: 'git', url: 'https://github.com/stablyai/orca-plugins.git', ref: 'main' },
  fetchedAt: 1_700_000_000_000,
  marketplace: {
    name: 'Orca Official Plugins',
    owner: 'stablyai',
    plugins: [
      {
        id: 'stablyai.orca-excalidraw',
        source: {
          kind: 'git',
          url: 'https://github.com/stablyai/orca-plugins.git',
          ref: 'main',
          path: 'plugins/excalidraw'
        },
        description: 'Draw and edit Excalidraw diagrams in Orca.',
        categories: ['editors', 'official'],
        releases: [
          {
            version: '1.2.0',
            name: 'Excalidraw',
            license: 'MIT',
            minimumOrca: '1.4.248',
            contributes: [{ kind: 'customEditors', name: 'Excalidraw' }]
          },
          { version: '1.1.0', name: 'Excalidraw' }
        ]
      }
    ]
  }
}

export const SAMPLE_SNAPSHOT_COMMUNITY = {
  schemaVersion: 2,
  sourceId: 'com1',
  source: { kind: 'git', url: 'https://github.com/stablyai/orca-community-plugins.git', ref: 'main' },
  fetchedAt: 1_700_000_005_000,
  marketplace: {
    name: 'Orca Community Plugins',
    owner: 'stablyai',
    plugins: [
      {
        id: 'alice.notes',
        source: { kind: 'git', url: 'https://github.com/alice/orca-notes.git', ref: 'main' },
        description: 'A sidebar panel for quick notes.',
        categories: ['panels'],
        releases: [
          {
            version: '0.3.0',
            name: 'Notes Panel',
            repository: 'https://github.com/alice/orca-notes',
            updatedAt: '2026-01-02T00:00:00Z',
            contributes: [{ kind: 'panels', name: 'Notes' }],
            capabilities: [{ kind: 'storage:own' }]
          }
        ]
      },
      {
        id: 'bob.zh-pack',
        source: { kind: 'git', url: 'https://github.com/bob/orca-zh.git', ref: 'main' },
        description: '完整的中文界面语言包，覆盖全部设置页面。',
        categories: ['language-packs'],
        releases: [{ version: '1.0.0', name: '中文语言包' }]
      },
      {
        id: 'carol.syntax',
        source: { kind: 'git', url: 'https://github.com/carol/orca-carol.git', ref: 'main' },
        description: 'Syntax highlighting for Carol files.',
        categories: [],
        releases: [
          {
            version: '2.0.0',
            name: 'Carol Syntax',
            repository: 'https://github.com/carol/orca-carol',
            updatedAt: '2025-06-01T00:00:00Z',
            contributes: [{ kind: 'syntaxes', name: 'Carol' }]
          }
        ]
      }
    ]
  }
}

export function writeOrcaFixture(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'orca-market-fixture-'))
  const snapshots = join(dir, 'plugins-data', 'marketplaces', 'snapshots')
  mkdirSync(snapshots, { recursive: true })
  mkdirSync(join(dir, 'plugins'), { recursive: true })
  writeFileSync(join(snapshots, 'off1.v2.json'), JSON.stringify(SAMPLE_SNAPSHOT_OFFICIAL))
  writeFileSync(join(snapshots, 'com1.v2.json'), JSON.stringify(SAMPLE_SNAPSHOT_COMMUNITY))
  writeFileSync(
    join(dir, 'plugins-data', 'plugin-install-stats.json'),
    JSON.stringify({
      schemaVersion: 1,
      plugins: {
        'alice.notes': { installs: 1200 },
        'stablyai.orca-excalidraw': { installs: 50 },
        'bob.zh-pack': { installs: 10 }
      }
    })
  )
  writeFileSync(
    join(dir, 'plugins', 'plugins.lock.json'),
    JSON.stringify({
      version: 1,
      plugins: {
        'alice.notes': {
          pluginKey: 'alice.notes',
          version: '0.2.0',
          source: { kind: 'marketplace' }
        }
      }
    })
  )
  return {
    dir,
    cleanup: () => rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 })
  }
}

export function fakeStorage(initial: Record<string, JsonValue> = {}): OrcaWorkerApi['storage'] {
  const data = new Map<string, JsonValue>(Object.entries(initial))
  return {
    async get(key: string) {
      return data.has(key) ? (data.get(key) as JsonValue) : null
    },
    async set(key: string, value: JsonValue) {
      data.set(key, value)
    },
    async delete(key: string) {
      data.delete(key)
    },
    async keys() {
      return [...data.keys()]
    },
    onDidChange() {
      return { dispose() {} }
    }
  }
}

export function fakeSecrets(initial: Record<string, string> = {}): OrcaWorkerApi['secrets'] {
  const data = new Map<string, string>(Object.entries(initial))
  return {
    async get(key: string) {
      return data.has(key) ? (data.get(key) as string) : null
    },
    async set(key: string, value: string) {
      data.set(key, value)
    },
    async delete(key: string) {
      data.delete(key)
    }
  }
}

export function fakeOrca(
  storage: OrcaWorkerApi['storage'] = fakeStorage(),
  secrets: OrcaWorkerApi['secrets'] = fakeSecrets()
): OrcaWorkerApi {
  return {
    storage,
    secrets,
    log() {}
  } as unknown as OrcaWorkerApi
}

export const SAMPLE_PRESETS: ProviderPreset[] = [
  {
    id: 'free',
    label: '免费机翻（MyMemory）',
    kind: 'free',
    baseUrl: '',
    model: '',
    needsKey: false,
    keyOptional: false,
    note: '无需配置，开箱即用。'
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    kind: 'llm',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    needsKey: true,
    keyOptional: false,
    note: '中文翻译自然、价格低。'
  },
  {
    id: 'custom',
    label: '自定义 OpenAI 兼容接口',
    kind: 'llm',
    baseUrl: '',
    model: '',
    needsKey: false,
    keyOptional: true,
    note: '任意 OpenAI 兼容接口。'
  }
]

export const SAMPLE_PROVIDER = {
  id: 'free' as const,
  label: '免费机翻（MyMemory）',
  kind: 'free' as const,
  baseUrl: '',
  model: '',
  hasKey: false,
  canTranslate: true,
  summary: '免费机翻 · 无需配置（MyMemory）'
}

export function sampleListingItem(overrides: Partial<ListingItem> = {}): ListingItem {
  return {
    key: 'alice.notes',
    name: 'Notes Panel',
    description: 'A sidebar panel for quick notes.',
    zhName: null,
    zhDesc: null,
    trSource: null,
    official: false,
    version: '0.3.0',
    groups: ['commands'],
    groupLabels: ['命令和面板'],
    updatedAt: 1_767_312_000_000,
    installs: 1200,
    license: 'MIT',
    minimumOrca: null,
    catalogId: 'com1',
    catalogName: 'Orca Community Plugins',
    repositoryUrl: 'https://github.com/alice/orca-notes',
    installed: false,
    installedVersion: null,
    updateAvailable: false,
    ...overrides
  }
}

export function sampleItems(): ListingItem[] {
  return [
    sampleListingItem({
      key: 'stablyai.orca-quiet-theme',
      name: 'Quiet Theme',
      description: 'A quiet dark theme for Orca.',
      zhName: 'Quiet 暗色主题',
      zhDesc: '安静的暗色主题，适合长时间编码。',
      trSource: 'curated',
      official: true,
      version: '1.2.0',
      groups: ['themes'],
      groupLabels: ['主题'],
      installs: 50,
      license: 'MIT',
      minimumOrca: '1.4.248',
      catalogId: 'off1',
      catalogName: 'Orca Official Plugins',
      repositoryUrl: 'https://github.com/stablyai/orca-plugins/tree/main/plugins/quiet-theme',
      updatedAt: null
    }),
    sampleListingItem({
      key: 'bob.zh-pack',
      name: '中文语言包',
      description: '完整的中文界面语言包，覆盖全部设置页面。',
      zhName: '中文语言包',
      zhDesc: '完整的中文界面语言包，覆盖全部设置页面。',
      trSource: 'native',
      version: '1.0.0',
      groups: ['translations'],
      groupLabels: ['翻译'],
      installs: 10,
      license: null,
      catalogId: 'com1',
      repositoryUrl: null,
      updatedAt: null
    }),
    sampleListingItem()
  ]
}

export function sampleBootstrap(overrides: Partial<BootstrapPayload> = {}): BootstrapPayload {
  return {
    total: 3,
    officialCount: 1,
    communityCount: 2,
    installedCount: 0,
    categories: [
      { key: 'commands', label: '命令和面板', count: 1 },
      { key: 'themes', label: '主题', count: 1 },
      { key: 'translations', label: '翻译', count: 1 }
    ],
    catalogs: [
      {
        id: 'off1',
        name: 'Orca Official Plugins',
        official: true,
        pluginCount: 1,
        fetchedAt: 1_700_000_000_000,
        sourceUrl: 'https://github.com/stablyai/orca-plugins.git'
      },
      {
        id: 'com1',
        name: 'Orca Community Plugins',
        official: false,
        pluginCount: 2,
        fetchedAt: 1_700_000_005_000,
        sourceUrl: 'https://github.com/stablyai/orca-community-plugins.git'
      }
    ],
    provider: SAMPLE_PROVIDER,
    cacheCount: 0,
    snapshotAt: 1_700_000_005_000,
    recommendedPageSize: 10,
    warnings: [],
    ...overrides
  }
}

export function sampleDetail(key: string): DetailPayload | null {
  const item = sampleItems().find(candidate => candidate.key === key)
  if (!item) {
    return null
  }
  return {
    ...item,
    releaseName: item.name,
    releaseCount: 2,
    contributes: [{ kind: 'panels', kindLabel: '侧栏面板', name: 'Notes', detail: null }],
    capabilities: ['storage:own'],
    capabilityLabels: ['使用插件自己的存储空间'],
    sourceKind: 'git',
    sourceLabel: 'alice/orca-notes',
    alsoInCatalogs: []
  }
}

export function sampleSettings(overrides: Partial<ProviderSettings> = {}): ProviderSettings {
  return {
    provider: 'free',
    baseUrl: '',
    model: '',
    hasKey: false,
    presets: SAMPLE_PRESETS,
    ...overrides
  }
}
