import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { effectiveGroups } from './categories'
import type { CatalogSummary } from './types'

export type InstalledInfo = { version: string; sourceKind: string }

export type RawContribute = { kind: string; name: string; detail: string | null }

export type CatalogEntry = {
  key: string
  name: string
  description: string
  categories: string[]
  groups: string[]
  official: boolean
  version: string
  releaseName: string
  releaseCount: number
  updatedAt: number | null
  installs: number
  license: string | null
  minimumOrca: string | null
  repositoryUrl: string | null
  catalogId: string
  catalogName: string
  catalogOfficial: boolean
  catalogOrder: number
  entryOrder: number
  contributes: RawContribute[]
  capabilities: string[]
  sourceKind: string
  sourceLabel: string
  alsoInCatalogs: string[]
}

export type CatalogData = {
  entries: CatalogEntry[]
  catalogs: CatalogSummary[]
  snapshotAt: number | null
  warnings: string[]
}

export type CatalogStoreOptions = {
  /** Overrides auto-detection; useful in tests and when Orca's data folder moved. */
  dataDirs?: string[]
}

type JsonRecord = Record<string, unknown>

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : null
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function cleanText(value: unknown): string {
  return asString(value).replace(/\s+/g, ' ')
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function parseTimestamp(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\/\S+$/i.test(value)
}

/** Datasets are matched in order; first existing root wins. */
export function orcaUserDataDirs(env: Record<string, string | undefined> = process.env): string[] {
  const home = homedir()
  const appData = env['APPDATA']
  const localAppData = env['LOCALAPPDATA']
  const candidates: Array<string | null | undefined> = [
    env['ORCA_USER_DATA_DIR'],
    appData ? join(appData, 'Orca') : null,
    appData ? join(appData, 'orca') : null,
    localAppData ? join(localAppData, 'Orca') : null,
    localAppData ? join(localAppData, 'orca') : null,
    join(home, 'AppData', 'Roaming', 'Orca'),
    join(home, 'Library', 'Application Support', 'Orca'),
    join(home, '.config', 'Orca'),
    join(home, '.config', 'orca'),
    join(home, '.orca')
  ]
  const seen = new Set<string>()
  const dirs: string[] = []
  for (const candidate of candidates) {
    if (!candidate) {
      continue
    }
    const folded = candidate.toLowerCase()
    if (!seen.has(folded)) {
      seen.add(folded)
      dirs.push(candidate)
    }
  }
  return dirs
}

function resolveDataRoot(dirs: string[]): string | null {
  let fallback: string | null = null
  for (const dir of dirs) {
    if (!existsSync(dir)) {
      continue
    }
    if (existsSync(join(dir, 'plugins-data', 'marketplaces', 'snapshots'))) {
      return dir
    }
    if (fallback === null && (existsSync(join(dir, 'plugins')) || existsSync(join(dir, 'plugins-data')))) {
      fallback = dir
    }
  }
  return fallback
}

function snapshotFiles(root: string): string[] {
  const dir = join(root, 'plugins-data', 'marketplaces', 'snapshots')
  try {
    return readdirSync(dir)
      .filter(name => name.endsWith('.json'))
      .sort()
      .map(name => join(dir, name))
  } catch {
    return []
  }
}

function readJsonFile(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

function isOfficialCatalog(name: string, sourceUrl: string): boolean {
  return /stablyai\/orca-plugins(?:\.git)?\/?$/i.test(sourceUrl) || /\bofficial\b/i.test(name)
}

function sourceLabelFor(source: JsonRecord | null): string {
  if (!source) {
    return 'Git'
  }
  const url = asString(source.url)
  const ref = asString(source.ref)
  const path = asString(source.path)
  const match = /^(?:https?:\/\/|git@)(?:www\.)?github\.com[:/]([^/]+)\/([^/#?]+?)(?:\.git)?\/?$/i.exec(url)
  const name = match ? `${match[1]}/${match[2]}` : url || 'Git'
  const withRef = ref ? `${name}@${ref}` : name
  return path ? `${withRef} · ${path}` : withRef
}

function repositoryFromSource(source: JsonRecord | null): string | null {
  if (!source) {
    return null
  }
  const url = asString(source.url)
  const path = asString(source.path)
  const ref = asString(source.ref) || 'main'
  if (!path) {
    return null
  }
  const match = /^(https?:\/\/github\.com\/([^/]+)\/([^/#?]+?))(?:\.git)?\/?$/i.exec(url)
  if (!match) {
    return null
  }
  const encoded = path.split('/').filter(Boolean).map(encodeURIComponent).join('/')
  return `${match[1]}/tree/${encodeURIComponent(ref)}/${encoded}`
}

function capabilityNames(raw: unknown): string[] {
  const names: string[] = []
  for (const item of asArray(raw)) {
    if (typeof item === 'string' && item.trim()) {
      names.push(item.trim())
      continue
    }
    const record = asRecord(item)
    const kind = record ? asString(record['kind']) : ''
    if (kind) {
      names.push(kind)
    }
  }
  return names
}

function parsesContributes(raw: unknown): RawContribute[] {
  const list: RawContribute[] = []
  for (const item of asArray(raw)) {
    const record = asRecord(item)
    if (!record) {
      continue
    }
    const kind = asString(record['kind'])
    const name = cleanText(record['name'])
    if (!kind || !name) {
      continue
    }
    const detail = cleanText(record['detail'])
    list.push({ kind, name, detail: detail || null })
  }
  return list
}

type ParsedSnapshot = {
  id: string
  name: string
  official: boolean
  sourceUrl: string
  fetchedAt: number | null
  entries: CatalogEntry[]
  pluginCount: number
  order: number
}

function parseSnapshot(file: string, stats: Record<string, number>, order: number, warnings: string[]): ParsedSnapshot | null {
  const doc = asRecord(readJsonFile(file))
  if (!doc) {
    warnings.push(`无法读取插件目录快照：${file}`)
    return null
  }
  const marketplace = asRecord(doc['marketplace'])
  const plugins = marketplace ? asArray(marketplace['plugins']) : []
  if (!marketplace || plugins.length === 0) {
    return null
  }
  const source = asRecord(doc['source'])
  const sourceUrl = source ? asString(source['url']) : ''
  const id = asString(doc['sourceId']) || file.replace(/^.*[\\/]/, '').replace(/\.v2\.json$|\.json$/, '')
  const name = cleanText(marketplace['name']) || id
  const official = isOfficialCatalog(name, sourceUrl)
  const fetchedAt = parseTimestamp(doc['fetchedAt'])
  const entries: CatalogEntry[] = []
  let entryOrder = 0

  for (const raw of plugins) {
    const record = asRecord(raw)
    if (!record) {
      continue
    }
    const key = asString(record['id'])
    if (!key) {
      continue
    }
    const releases = asArray(record['releases'])
    const latest = asRecord(releases[0]) ?? {}
    const categories = asArray(record['categories'])
      .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
      .map(item => item.trim())
    const contributes = parsesContributes(latest['contributes'])
    const groups = effectiveGroups(categories, contributes)
    const releaseRepository = asString(latest['repository'])
    const repositoryUrl = isHttpUrl(releaseRepository) ? releaseRepository : repositoryFromSource(asRecord(record['source']))
    const releaseName = cleanText(latest['name'])
    const description = cleanText(record['description'])

    entries.push({
      key,
      name: releaseName || key,
      description,
      categories,
      groups,
      official: categories.includes('official') || (official && key.startsWith('stablyai.orca-')),
      version: asString(latest['version']),
      releaseName: releaseName || key,
      releaseCount: releases.length,
      updatedAt: parseTimestamp(latest['updatedAt']),
      installs: stats[key] ?? 0,
      license: asString(latest['license']) || null,
      minimumOrca: asString(latest['minimumOrca']) || null,
      repositoryUrl,
      catalogId: id,
      catalogName: name,
      catalogOfficial: official,
      catalogOrder: order,
      entryOrder: entryOrder++,
      contributes,
      capabilities: capabilityNames(latest['capabilities']),
      sourceKind: asString(asRecord(record['source'])?.['kind']) || 'git',
      sourceLabel: sourceLabelFor(asRecord(record['source'])),
      alsoInCatalogs: []
    })
  }

  return { id, name, official, sourceUrl, fetchedAt, entries, pluginCount: entries.length, order }
}

function readStats(root: string): Record<string, number> {
  const doc = asRecord(readJsonFile(join(root, 'plugins-data', 'plugin-install-stats.json')))
  const plugins = doc ? asRecord(doc['plugins']) : null
  const stats: Record<string, number> = {}
  if (!plugins) {
    return stats
  }
  for (const [key, value] of Object.entries(plugins)) {
    const record = asRecord(value)
    const installs = record ? asNumber(record['installs']) : null
    if (installs !== null) {
      stats[key] = installs
    }
  }
  return stats
}

/** Compares dotted numeric versions; a pre-release suffix sorts before its release. */
export function isNewerVersion(latest: string, installed: string): boolean {
  const parse = (value: string): { parts: number[]; pre: boolean } => {
    const trimmed = value.trim().replace(/^v/i, '')
    const dash = trimmed.indexOf('-')
    const core = dash === -1 ? trimmed : trimmed.slice(0, dash)
    const pre = dash !== -1 || trimmed.includes('+')
    const parts = core
      .split('.')
      .map(part => {
        const match = /^\d+/.exec(part)
        return match ? Number(match[0]) : 0
      })
    return { parts, pre }
  }
  const a = parse(latest)
  const b = parse(installed)
  if (a.parts.length === 0 || b.parts.length === 0) {
    return false
  }
  const length = Math.max(a.parts.length, b.parts.length)
  for (let index = 0; index < length; index += 1) {
    const left = a.parts[index] ?? 0
    const right = b.parts[index] ?? 0
    if (left !== right) {
      return left > right
    }
  }
  return !a.pre && b.pre
}

/**
 * Loads Orca's own marketplace snapshots (the catalog files its Settings → Plugins page
 * reads), install counts and install lockfile. Re-reads only when a file changes.
 */
export class CatalogStore {
  private readonly dataDirs: string[] | undefined
  private data: CatalogData | null = null
  private installedMap: Map<string, InstalledInfo> = new Map()
  private signature = ''

  constructor(options: CatalogStoreOptions = {}) {
    this.dataDirs = options.dataDirs
  }

  private roots(): string[] {
    return this.dataDirs ?? orcaUserDataDirs()
  }

  private computeSignature(root: string | null): string {
    if (!root) {
      return 'none'
    }
    const files = [
      ...snapshotFiles(root),
      join(root, 'plugins-data', 'plugin-install-stats.json'),
      join(root, 'plugins', 'plugins.lock.json')
    ]
    const parts: string[] = [root]
    for (const file of files) {
      try {
        const stat = statSync(file)
        parts.push(`${file}:${stat.size}:${stat.mtimeMs}`)
      } catch {
        // A missing optional file is part of the signature too.
        parts.push(`${file}:missing`)
      }
    }
    return parts.join('|')
  }

  private loadInstalled(root: string | null): Map<string, InstalledInfo> {
    const map = new Map<string, InstalledInfo>()
    if (!root) {
      return map
    }
    const doc = asRecord(readJsonFile(join(root, 'plugins', 'plugins.lock.json')))
    const plugins = doc ? asRecord(doc['plugins']) : null
    if (!plugins) {
      return map
    }
    for (const [key, value] of Object.entries(plugins)) {
      const record = asRecord(value)
      if (!record) {
        continue
      }
      const source = asRecord(record['source'])
      map.set(key, {
        version: asString(record['version']),
        sourceKind: source ? asString(source['kind']) : ''
      })
    }
    return map
  }

  /** The Orca data folder this store reads from, when one exists. */
  rootDir(): string | null {
    return resolveDataRoot(this.roots())
  }

  installed(): Map<string, InstalledInfo> {
    this.load(false)
    return this.installedMap
  }

  load(force = false): CatalogData {
    const root = resolveDataRoot(this.roots())
    const signature = this.computeSignature(root)
    if (!force && this.data && signature === this.signature) {
      return this.data
    }
    this.signature = signature
    this.installedMap = this.loadInstalled(root)
    const warnings: string[] = []
    if (!root) {
      warnings.push('没有找到插件市场缓存。请先打开一次 Orca 的「设置 → 插件」页面，让 Orca 拉取插件目录，然后点击「刷新」。')
      this.data = { entries: [], catalogs: [], snapshotAt: null, warnings }
      return this.data
    }
    const stats = readStats(root)
    const parsed: ParsedSnapshot[] = []
    for (const file of snapshotFiles(root)) {
      const snapshot = parseSnapshot(file, stats, parsed.length, warnings)
      if (snapshot) {
        parsed.push(snapshot)
      }
    }
    // Official catalogs come first, then older (earlier configured) ones, so their listing
    // wins when the same plugin key appears in more than one catalog.
    const fetchedOrder = (snapshot: ParsedSnapshot): number => snapshot.fetchedAt ?? Number.MAX_SAFE_INTEGER
    parsed.sort(
      (a, b) =>
        Number(b.official) - Number(a.official) ||
        fetchedOrder(a) - fetchedOrder(b) ||
        a.name.localeCompare(b.name)
    )
    const entries: CatalogEntry[] = []
    const byKey = new Map<string, CatalogEntry>()
    const catalogs: CatalogSummary[] = []
    let snapshotAt: number | null = null
    parsed.forEach((snapshot, order) => {
      catalogs.push({
        id: snapshot.id,
        name: snapshot.name,
        official: snapshot.official,
        pluginCount: snapshot.pluginCount,
        fetchedAt: snapshot.fetchedAt,
        sourceUrl: snapshot.sourceUrl
      })
      if (snapshot.fetchedAt !== null && (snapshotAt === null || snapshot.fetchedAt > snapshotAt)) {
        snapshotAt = snapshot.fetchedAt
      }
      for (const entry of snapshot.entries) {
        entry.catalogOrder = order
        const existing = byKey.get(entry.key)
        if (existing) {
          if (!existing.alsoInCatalogs.includes(entry.catalogName)) {
            existing.alsoInCatalogs.push(entry.catalogName)
          }
          continue
        }
        byKey.set(entry.key, entry)
        entries.push(entry)
      }
    })
    if (entries.length === 0) {
      warnings.push('没有找到插件市场缓存。请先打开一次 Orca 的「设置 → 插件」页面，让 Orca 拉取插件目录，然后点击「刷新」。')
    }
    this.data = { entries, catalogs, snapshotAt, warnings }
    return this.data
  }
}
