import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import {
  CatalogStore,
  isNewerVersion,
  type CatalogData,
  type CatalogEntry,
  type InstalledInfo
} from './catalog'
import { categoryLabel, sortGroupKeys } from './categories'
import './protocol'
import { TranslationEngine, type EngineEntry } from './translator'
import type {
  BootstrapPayload,
  CategoryCount,
  DetailPayload,
  HomePayload,
  InstallInput,
  InstallResult,
  ListingFilter,
  ListingItem,
  ListingQuery,
  ListingResult,
  ListingSort,
  ProviderSettings,
  ProviderSettingsInput,
  SettingsTestResult,
  TranslateInput,
  TranslateResult,
  TranslatedItem
} from './types'

export type CliOutcome = {
  code: number | null
  stdout: string
  stderr: string
  spawnError?: string
  timedOut?: boolean
}

export type OrcaRunner = (args: string[], options: { timeoutMs: number }) => Promise<CliOutcome>

export type WorkerDeps = {
  /** Overrides where Orca's data folder is looked up (tests pass a temp folder). */
  dataDirs?: string[]
  fetchImpl?: typeof fetch
  now?: () => number
  runOrca?: OrcaRunner
  catalogStore?: CatalogStore
}

export type MarketWorker = {
  bootstrap(input?: { refresh?: boolean }): Promise<BootstrapPayload>
  home(input?: { refresh?: boolean }): Promise<HomePayload>
  list(query: ListingQuery): Promise<ListingResult>
  detail(key: string): Promise<DetailPayload | null>
  translate(input: TranslateInput, signal?: AbortSignal): Promise<TranslateResult>
  settingsGet(): Promise<ProviderSettings>
  settingsSet(input: ProviderSettingsInput): Promise<ProviderSettings>
  settingsTest(input?: ProviderSettingsInput, signal?: AbortSignal): Promise<SettingsTestResult>
  install(input: InstallInput): Promise<InstallResult>
  cacheClear(): Promise<{ cleared: boolean }>
}

const CONTRIBUTE_KIND_LABELS: Record<string, string> = {
  panels: '侧栏面板',
  commands: '命令',
  events: '事件',
  hooks: '钩子',
  languagePacks: '界面语言包',
  keybindings: '快捷键',
  vmRecipes: '虚拟机配方',
  themes: '应用主题',
  terminalThemes: '终端主题',
  iconThemes: '图标主题',
  fonts: '字体',
  syntaxes: '语法高亮',
  customEditors: '自定义编辑器',
  newFiles: '新建文件模板',
  settings: '设置项',
  statusBarItems: '状态栏项',
  mcpServers: 'MCP 服务'
}

const CAPABILITY_LABELS: Record<string, string> = {
  'workspace:read': '读取项目、工作区与终端列表',
  'workspace:write': '修改工作区并执行 Orca 内置命令',
  'agent:read': '接收智能体状态变化',
  'agent:launch': '在终端中启动或恢复智能体',
  'terminal:send': '向终端发送命令',
  'terminal:read': '读取终端输出',
  'notifications:show': '显示桌面通知',
  'storage:own': '使用插件自己的存储空间',
  'secrets:own': '保存加密密钥',
  'settings:own': '读写插件设置',
  'appearance:write': '应用界面与终端配色',
  'workspace:create': '创建分支与工作树',
  'automation:read': '读取自动化任务',
  'automation:write': '创建与管理自动化任务',
  'history:read': '读取历史会话列表'
}

function contributeKindLabel(kind: string): string {
  return CONTRIBUTE_KIND_LABELS[kind] ?? kind
}

function capabilityLabel(kind: string): string {
  return CAPABILITY_LABELS[kind] ?? kind
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function toEngineEntry(entry: CatalogEntry): EngineEntry {
  return { key: entry.key, name: entry.name, description: entry.description }
}

function buildListingItem(entry: CatalogEntry, installed: InstalledInfo | undefined, translation: TranslatedItem | undefined): ListingItem {
  const installedVersion = installed?.version || null
  return {
    key: entry.key,
    name: entry.name,
    description: entry.description,
    zhName: translation?.zhName ?? null,
    zhDesc: translation?.zhDesc ?? null,
    trSource: translation?.trSource ?? null,
    official: entry.official,
    version: entry.version,
    groups: entry.groups,
    groupLabels: entry.groups.map(categoryLabel),
    updatedAt: entry.updatedAt,
    installs: entry.installs,
    license: entry.license,
    minimumOrca: entry.minimumOrca,
    catalogId: entry.catalogId,
    catalogName: entry.catalogName,
    repositoryUrl: entry.repositoryUrl,
    installed: Boolean(installed),
    installedVersion,
    updateAvailable: Boolean(installedVersion && entry.version && isNewerVersion(entry.version, installedVersion))
  }
}

function categoryCounts(data: CatalogData): CategoryCount[] {
  const counts = new Map<string, number>()
  for (const entry of data.entries) {
    for (const group of entry.groups) {
      counts.set(group, (counts.get(group) ?? 0) + 1)
    }
  }
  return sortGroupKeys(counts.keys()).map(key => ({ key, label: categoryLabel(key), count: counts.get(key) ?? 0 }))
}

function defaultPageSize(kind: 'free' | 'llm'): number {
  // Free machine translation has a daily character budget, so keep first pages small.
  return kind === 'free' ? 10 : 20
}

function isListingFilter(value: unknown): value is ListingFilter {
  return value === 'all' || value === 'official' || value === 'community' || value === 'installed'
}

function isListingSort(value: unknown): value is ListingSort {
  return value === 'popular' || value === 'name' || value === 'updated'
}

/**
 * The CLI to spawn. A worker's PATH is not the user's shell PATH and need not contain Orca's
 * bin folder, so look next to the running Orca executable first, then fall back to the name.
 */
export function resolveOrcaCli(
  env: Record<string, string | undefined> = process.env,
  execPath: string = process.execPath,
  platform: string = process.platform
): string {
  const supplied = (env['ORCA_CLI_COMMAND'] ?? '').trim()
  if (supplied) {
    return supplied
  }
  const name = platform === 'win32' ? 'orca.exe' : 'orca'
  const exeDir = dirname(execPath)
  const candidates = [
    join(exeDir, 'resources', 'bin', name),
    join(exeDir, '..', 'Resources', 'bin', name),
    join(exeDir, '..', 'resources', 'bin', name)
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate
    }
  }
  return name
}

/** The default `runOrca`: calls the Orca CLI on this machine, never through a shell. */
export function execOrcaCli(args: string[], options: { timeoutMs: number }): Promise<CliOutcome> {
  return new Promise(resolve => {
    try {
      const cli = resolveOrcaCli()
      // Workers forked from Orca's Electron process inherit ELECTRON_RUN_AS_NODE; left in place,
      // an Electron binary may start as plain Node instead of the CLI.
      const env: Record<string, string | undefined> = { ...process.env }
      delete env['ELECTRON_RUN_AS_NODE']
      execFile(
        cli,
        args,
        { timeout: options.timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true, encoding: 'utf8', env },
        (error, stdout, stderr) => {
          if (!error) {
            resolve({ code: 0, stdout: stdout ?? '', stderr: stderr ?? '' })
            return
          }
          const detail = error as { code?: number | string | null; killed?: boolean; message?: string }
          const spawnError = typeof detail.code === 'string' ? detail.message || detail.code : undefined
          const code = typeof detail.code === 'number' ? detail.code : null
          resolve({
            code,
            stdout: stdout ?? '',
            stderr: stderr ?? '',
            ...(spawnError ? { spawnError } : {}),
            timedOut: Boolean(detail.killed)
          })
        }
      )
    } catch (error) {
      resolve({ code: null, stdout: '', stderr: '', spawnError: error instanceof Error ? error.message : String(error) })
    }
  })
}

function parseCliJson(text: string): Record<string, unknown> | null {
  const trimmed = text.trim()
  if (!trimmed) {
    return null
  }
  const attempt = (candidate: string): Record<string, unknown> | null => {
    try {
      const parsed: unknown = JSON.parse(candidate)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
  const direct = attempt(trimmed)
  if (direct) {
    return direct
  }
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  return start !== -1 && end > start ? attempt(trimmed.slice(start, end + 1)) : null
}

function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max)}…` : clean
}

export function createWorker(orca: OrcaWorkerApi, deps: WorkerDeps = {}): MarketWorker {
  const store = deps.catalogStore ?? new CatalogStore({ dataDirs: deps.dataDirs })
  const engine = new TranslationEngine({
    storage: orca.storage,
    secrets: orca.secrets,
    fetchImpl: deps.fetchImpl,
    now: deps.now
  })
  const runOrca = deps.runOrca ?? execOrcaCli

  async function bootstrap(input?: { refresh?: boolean }): Promise<BootstrapPayload> {
    const data = store.load(Boolean(input?.refresh))
    const installed = store.installed()
    const resolved = await engine.getResolved()
    const provider = await engine.summary()
    const officialCount = data.entries.filter(entry => entry.official).length
    const installedCount = data.entries.reduce((count, entry) => count + (installed.has(entry.key) ? 1 : 0), 0)
    return {
      total: data.entries.length,
      officialCount,
      communityCount: data.entries.length - officialCount,
      installedCount,
      categories: categoryCounts(data),
      catalogs: data.catalogs,
      provider,
      cacheCount: await engine.cacheCount(),
      snapshotAt: data.snapshotAt,
      recommendedPageSize: defaultPageSize(resolved.kind),
      warnings: data.warnings
    }
  }

  async function list(query: ListingQuery): Promise<ListingResult> {
    const data = store.load(false)
    const installed = store.installed()
    const resolved = await engine.getResolved()
    const tokens = (typeof query.query === 'string' ? query.query : '').toLowerCase().split(/\s+/).filter(Boolean)
    if (tokens.length > 0) {
      // Chinese search matches cached translations too, not only the ones seen this session.
      await engine.warmCache()
    }
    const group = typeof query.group === 'string' && query.group ? query.group : ''
    const filter: ListingFilter = isListingFilter(query.filter) ? query.filter : 'all'
    const sort: ListingSort = isListingSort(query.sort) ? query.sort : 'popular'

    type Row = { entry: CatalogEntry; peek: TranslatedItem }
    const rows: Row[] = []
    for (const entry of data.entries) {
      if (filter === 'official' && !entry.official) {
        continue
      }
      if (filter === 'community' && entry.official) {
        continue
      }
      if (filter === 'installed' && !installed.has(entry.key)) {
        continue
      }
      if (group && !entry.groups.includes(group)) {
        continue
      }
      const peek = engine.peek(toEngineEntry(entry))
      if (tokens.length > 0) {
        const haystack = [
          entry.key,
          entry.name,
          entry.description,
          peek.zhName ?? '',
          peek.zhDesc ?? '',
          entry.catalogName,
          entry.sourceLabel,
          ...entry.groups.map(categoryLabel)
        ]
          .join('\n')
          .toLowerCase()
        if (!tokens.every(token => haystack.includes(token))) {
          continue
        }
      }
      rows.push({ entry, peek })
    }

    const collator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' })
    const title = (row: Row): string => row.peek.zhName || row.entry.name
    rows.sort((a, b) => {
      if (sort === 'name') {
        return collator.compare(title(a), title(b)) || b.entry.installs - a.entry.installs || a.entry.key.localeCompare(b.entry.key)
      }
      if (sort === 'updated') {
        const left = a.entry.updatedAt ?? 0
        const right = b.entry.updatedAt ?? 0
        return right - left || b.entry.installs - a.entry.installs || a.entry.key.localeCompare(b.entry.key)
      }
      return (
        b.entry.installs - a.entry.installs ||
        Number(b.entry.official) - Number(a.entry.official) ||
        a.entry.catalogOrder - b.entry.catalogOrder ||
        a.entry.entryOrder - b.entry.entryOrder
      )
    })

    const requestedPageSize = typeof query.pageSize === 'number' && Number.isFinite(query.pageSize) ? Math.floor(query.pageSize) : defaultPageSize(resolved.kind)
    const pageSize = clamp(requestedPageSize, 1, 30)
    const total = rows.length
    const pageCount = Math.max(1, Math.ceil(total / pageSize))
    const requestedPage = typeof query.page === 'number' && Number.isFinite(query.page) ? Math.floor(query.page) : 1
    const page = clamp(requestedPage, 1, pageCount)
    const slice = rows.slice((page - 1) * pageSize, page * pageSize)
    const translations = await engine.attach(slice.map(row => toEngineEntry(row.entry)))
    const items = slice.map(row =>
      buildListingItem(row.entry, installed.get(row.entry.key), translations.get(row.entry.key))
    )
    return {
      items,
      total,
      page,
      pageSize,
      pageCount,
      totalInCatalog: data.entries.length,
      snapshotAt: data.snapshotAt,
      warnings: data.warnings
    }
  }

  async function home(input?: { refresh?: boolean }): Promise<HomePayload> {
    const boot = await bootstrap(input)
    const firstPage = await list({ page: 1, pageSize: boot.recommendedPageSize })
    return { boot, list: firstPage }
  }

  async function detail(key: string): Promise<DetailPayload | null> {
    const data = store.load(false)
    const entry = data.entries.find(candidate => candidate.key === key)
    if (!entry) {
      return null
    }
    const translations = await engine.attach([toEngineEntry(entry)])
    const item = buildListingItem(entry, store.installed().get(entry.key), translations.get(entry.key))
    return {
      ...item,
      releaseName: entry.releaseName,
      releaseCount: entry.releaseCount,
      contributes: entry.contributes.map(item => ({
        kind: item.kind,
        kindLabel: contributeKindLabel(item.kind),
        name: item.name,
        detail: item.detail
      })),
      capabilities: entry.capabilities,
      capabilityLabels: entry.capabilities.map(capabilityLabel),
      sourceKind: entry.sourceKind,
      sourceLabel: entry.sourceLabel,
      alsoInCatalogs: entry.alsoInCatalogs
    }
  }

  async function translate(input: TranslateInput, signal?: AbortSignal): Promise<TranslateResult> {
    const keys = Array.isArray(input?.keys)
      ? input.keys.filter((key): key is string => typeof key === 'string' && key.trim() !== '')
      : []
    const data = store.load(false)
    const byKey = new Map(data.entries.map(entry => [entry.key, entry]))
    const entries = [...new Set(keys)]
      .map(key => byKey.get(key))
      .filter((entry): entry is CatalogEntry => Boolean(entry))
      .slice(0, 60)
    if (entries.length === 0) {
      return { items: [], provider: await engine.summary(), error: null, cacheCount: await engine.cacheCount() }
    }
    return engine.translate(entries.map(toEngineEntry), Boolean(input?.force), signal)
  }

  async function settingsGet(): Promise<ProviderSettings> {
    return engine.settingsPayload()
  }

  async function settingsSet(input: ProviderSettingsInput): Promise<ProviderSettings> {
    return engine.saveSettings(input)
  }

  async function settingsTest(input?: ProviderSettingsInput, signal?: AbortSignal): Promise<SettingsTestResult> {
    return engine.testSettings(input, signal)
  }

  async function cacheClear(): Promise<{ cleared: boolean }> {
    return { cleared: await engine.clearCache() }
  }

  async function install(input: InstallInput): Promise<InstallResult> {
    const key = typeof input?.key === 'string' ? input.key.trim() : ''
    const fail = (message: string, status: InstallResult['status'] = 'error', approvalFingerprint: string | null = null): InstallResult => ({
      ok: false,
      status,
      message,
      approvalFingerprint,
      installedVersion: null,
      key
    })
    if (!key) {
      return fail('缺少要安装的插件 ID。')
    }
    const data = store.load(false)
    const entry = data.entries.find(candidate => candidate.key === key)
    if (!entry) {
      return fail('目录中找不到这个插件。请点击「刷新」重新读取插件目录后再试。')
    }
    const update = Boolean(input.update)
    const args = update
      ? ['plugin', 'update', key, '--json']
      : ['plugin', 'install', key, '--catalog', input.catalogId || entry.catalogId, '--json']
    if (typeof input.approve === 'string' && input.approve.trim() !== '') {
      args.push('--approve', input.approve.trim())
    }
    const outcome = await runOrca(args, { timeoutMs: 110_000 })
    if (outcome.timedOut) {
      return fail('调用 Orca 安装插件超时（110 秒）。请稍后在「设置 → 插件」中查看安装状态，或重试。')
    }
    if (outcome.spawnError) {
      return fail(`无法调用 Orca 命令行（orca）：${outcome.spawnError}。请在 Orca 的「设置 → 插件」中手动搜索并安装。`)
    }
    const parsed = parseCliJson(outcome.stdout)
    if (outcome.code === 0 && parsed && parsed['ok'] === true) {
      const result = parsed['result'] && typeof parsed['result'] === 'object' ? (parsed['result'] as Record<string, unknown>) : {}
      const version = typeof result['version'] === 'string' && result['version'] ? result['version'] : entry.version
      // Re-read the lockfile so the panel immediately sees the new installed state.
      store.load(true)
      const verb = update ? '已更新' : '已安装'
      const suffix = update ? '' : '可在「设置 → 插件」中查看或启用。'
      return {
        ok: true,
        status: update ? 'updated' : 'installed',
        message: `${verb} ${key}${version ? ` v${version}` : ''}。${suffix}`,
        approvalFingerprint: null,
        installedVersion: version || null,
        key
      }
    }
    const error = parsed && parsed['error'] && typeof parsed['error'] === 'object' ? (parsed['error'] as Record<string, unknown>) : null
    if (error) {
      const code = typeof error['code'] === 'string' ? error['code'] : ''
      const message = typeof error['message'] === 'string' && error['message'].trim() ? error['message'].trim() : 'Orca 未能完成安装。'
      const errorData = error['data'] && typeof error['data'] === 'object' ? (error['data'] as Record<string, unknown>) : null
      const fingerprint = errorData && typeof errorData['approvalFingerprint'] === 'string' ? errorData['approvalFingerprint'] : null
      if ((code === 'approval_required' || code === 'approval_stale') && fingerprint) {
        return fail(truncate(message, 1200), 'needs_approval', fingerprint)
      }
      return fail(truncate(message, 800))
    }
    const detail = outcome.stderr.trim() || outcome.stdout.trim()
    return fail(detail ? truncate(detail, 600) : `Orca 命令以退出码 ${outcome.code ?? '未知'} 结束，没有返回可读的结果。`)
  }

  return {
    bootstrap,
    home,
    list,
    detail,
    translate,
    settingsGet,
    settingsSet,
    settingsTest,
    install,
    cacheClear
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  const worker = createWorker(orca)
  orca.panels.handle('market.bootstrap', input => worker.bootstrap(input))
  orca.panels.handle('market.home', input => worker.home(input))
  orca.panels.handle('market.list', input => worker.list(input))
  orca.panels.handle('market.detail', input => worker.detail(input?.key ?? ''))
  orca.panels.handle('market.translate', (input, context) => worker.translate(input, context?.signal))
  orca.panels.handle('market.settings.get', () => worker.settingsGet())
  orca.panels.handle('market.settings.set', input => worker.settingsSet(input))
  orca.panels.handle('market.settings.test', (input, context) => worker.settingsTest(input, context?.signal))
  orca.panels.handle('market.install', input => worker.install(input))
  orca.panels.handle('market.cache.clear', () => worker.cacheClear())
  orca.log('[market-translator] worker ready')
}
