import { createHash } from 'node:crypto'
import type { OrcaWorkerApi } from 'orca/worker'
import { CURATED_ZH } from './curated-zh'
import {
  PROVIDER_PRESETS,
  TranslateError,
  findPreset,
  isProviderId,
  translateWithLlm,
  translateWithMyMemory,
  type LlmConfig,
  type ProviderItem,
  type ProviderResult
} from './providers'
import type {
  ProviderId,
  ProviderPreset,
  ProviderSettings,
  ProviderSettingsInput,
  ProviderSummary,
  SettingsTestResult,
  TranslateResult,
  TranslatedItem,
  TrSource
} from './types'

type Storage = OrcaWorkerApi['storage']
type Secrets = OrcaWorkerApi['secrets']

export type EngineDeps = {
  storage: Storage
  secrets: Secrets
  fetchImpl?: typeof fetch
  now?: () => number
}

export type EngineEntry = { key: string; name: string; description: string }

type StoredSettings = { provider: ProviderId; baseUrl: string; model: string }

type CacheValue = { t: string; s: 'free' | 'llm'; at: number }

export type ResolvedConfig = {
  id: ProviderId
  kind: 'free' | 'llm'
  label: string
  baseUrl: string
  model: string
  apiKey: string
  hasKey: boolean
  usable: boolean
  preset: ProviderPreset
}

const SETTINGS_KEY = 'settings'
const CACHE_PREFIX = 'tr:'
const MAX_MODEL_LENGTH = 120

function sha1(text: string): string {
  return createHash('sha1').update(text, 'utf8').digest('hex')
}

function cacheKey(kind: 'n' | 'd', text: string): string {
  return `${CACHE_PREFIX}${kind}:${sha1(text)}`
}

function apiKeySecret(provider: ProviderId): string {
  return `apiKey:${provider}`
}

function parseCacheValue(raw: unknown): CacheValue | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null
  }
  const record = raw as Record<string, unknown>
  const text = record['t']
  const source = record['s']
  const at = record['at']
  if (typeof text !== 'string' || (source !== 'free' && source !== 'llm')) {
    return null
  }
  return { t: text, s: source, at: typeof at === 'number' ? at : 0 }
}

function parseStoredSettings(raw: unknown): StoredSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { provider: 'free', baseUrl: '', model: '' }
  }
  const record = raw as Record<string, unknown>
  const provider = isProviderId(record['provider']) ? record['provider'] : 'free'
  const baseUrl = typeof record['baseUrl'] === 'string' ? record['baseUrl'] : ''
  const model = typeof record['model'] === 'string' ? record['model'] : ''
  return { provider, baseUrl, model }
}

/** Chinese text needs no translation: enough Han characters relative to Latin letters. */
export function looksChinese(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) {
    return false
  }
  const han = (trimmed.match(/[㐀-鿿]/g) ?? []).length
  if (han < 4) {
    return false
  }
  const latin = (trimmed.match(/[A-Za-z]/g) ?? []).length
  return han * 3 >= latin
}

function sanitizeUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '')
  if (!trimmed) {
    return ''
  }
  if (!/^https?:\/\/\S+$/i.test(trimmed)) {
    throw new TranslateError('invalid_params', '接口地址需以 http:// 或 https:// 开头。')
  }
  return trimmed
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function codeOf(error: unknown): string {
  return error instanceof TranslateError ? error.code : 'provider_error'
}

function partialOf(error: unknown): Map<string, ProviderResult> | null {
  const partial = (error as { partial?: unknown } | null)?.partial
  return partial instanceof Map ? (partial as Map<string, ProviderResult>) : null
}

/**
 * Resolves translations for marketplace entries: curated Chinese first, then the plugin's
 * cache, then the configured provider (free machine translation or an OpenAI-compatible
 * model). Successful translations are cached in plugin storage, keyed by a hash of the
 * source text, so each string is translated once.
 */
export class TranslationEngine {
  private readonly storage: Storage
  private readonly secrets: Secrets
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private readonly mem = new Map<string, CacheValue | null>()
  private cacheWarmed = false

  constructor(deps: EngineDeps) {
    this.storage = deps.storage
    this.secrets = deps.secrets
    this.fetchImpl = deps.fetchImpl ?? ((input, init) => fetch(input, init))
    this.now = deps.now ?? Date.now
  }

  presets(): ProviderPreset[] {
    return PROVIDER_PRESETS
  }

  private async readSettings(): Promise<StoredSettings> {
    return parseStoredSettings(await this.storage.get(SETTINGS_KEY))
  }

  private async readKey(provider: ProviderId): Promise<string> {
    const value = await this.secrets.get(apiKeySecret(provider))
    return typeof value === 'string' ? value.trim() : ''
  }

  private async resolveFor(
    stored: StoredSettings,
    apiKey: string,
    preset: ProviderPreset
  ): Promise<ResolvedConfig> {
    const baseUrl = stored.baseUrl || preset.baseUrl
    const model = stored.model || preset.model
    const hasKey = apiKey !== ''
    const usable = preset.kind === 'free' ? true : baseUrl !== '' && model !== '' && (!preset.needsKey || hasKey)
    return {
      id: preset.id,
      kind: preset.kind,
      label: preset.label,
      baseUrl,
      model,
      apiKey,
      hasKey,
      usable,
      preset
    }
  }

  async getResolved(): Promise<ResolvedConfig> {
    const stored = await this.readSettings()
    const preset = findPreset(stored.provider)
    const apiKey = await this.readKey(stored.provider)
    return this.resolveFor(stored, apiKey, preset)
  }

  private summaryOf(config: ResolvedConfig): ProviderSummary {
    let summary: string
    if (config.kind === 'free') {
      summary = '免费机翻 · 无需配置（MyMemory）'
    } else if (!config.usable) {
      summary =
        config.preset.needsKey && !config.hasKey
          ? `${config.label} · 尚未填写 API Key`
          : `${config.label} · 尚未配置完整`
    } else {
      summary = `${config.label} · ${config.model}`
    }
    return {
      id: config.id,
      label: config.label,
      kind: config.kind,
      baseUrl: config.baseUrl,
      model: config.model,
      hasKey: config.hasKey,
      canTranslate: config.usable,
      summary
    }
  }

  async summary(): Promise<ProviderSummary> {
    return this.summaryOf(await this.getResolved())
  }

  async settingsPayload(): Promise<ProviderSettings> {
    const config = await this.getResolved()
    return {
      provider: config.id,
      baseUrl: config.baseUrl,
      model: config.model,
      hasKey: config.hasKey,
      presets: PROVIDER_PRESETS
    }
  }

  async saveSettings(input: ProviderSettingsInput): Promise<ProviderSettings> {
    if (!input || !isProviderId(input.provider)) {
      throw new TranslateError('invalid_params', '未知的翻译服务。')
    }
    const preset = findPreset(input.provider)
    const current = await this.readSettings()
    const changed = current.provider !== input.provider
    const baseUrl =
      input.baseUrl !== undefined
        ? sanitizeUrl(input.baseUrl)
        : changed || !current.baseUrl
          ? preset.baseUrl
          : sanitizeUrl(current.baseUrl)
    const model =
      input.model !== undefined
        ? input.model.trim()
        : changed || !current.model
          ? preset.model
          : current.model.trim()
    if (model.length > MAX_MODEL_LENGTH) {
      throw new TranslateError('invalid_params', `模型名称过长（最多 ${MAX_MODEL_LENGTH} 个字符）。`)
    }
    if (preset.kind === 'llm' && !baseUrl) {
      throw new TranslateError('invalid_params', '请填写接口地址（Base URL）。')
    }
    if (preset.kind === 'llm' && !model) {
      throw new TranslateError('invalid_params', '请填写模型名称。')
    }
    await this.storage.set(SETTINGS_KEY, { provider: input.provider, baseUrl, model })
    if (input.apiKey === null) {
      await this.secrets.delete(apiKeySecret(input.provider))
    } else if (typeof input.apiKey === 'string' && input.apiKey.trim() !== '') {
      await this.secrets.set(apiKeySecret(input.provider), input.apiKey.trim())
    }
    return this.settingsPayload()
  }

  async testSettings(input?: ProviderSettingsInput, signal?: AbortSignal): Promise<SettingsTestResult> {
    let config: ResolvedConfig | null = null
    try {
      const stored = await this.readSettings()
      let provider: ProviderId = stored.provider
      let baseUrl = stored.baseUrl
      let model = stored.model
      let apiKey = await this.readKey(stored.provider)
      if (input && input.provider !== undefined) {
        if (!isProviderId(input.provider)) {
          throw new TranslateError('invalid_params', '未知的翻译服务。')
        }
        const preset = findPreset(input.provider)
        if (input.provider !== stored.provider) {
          baseUrl = ''
          model = ''
          apiKey = ''
        }
        provider = input.provider
        if (input.baseUrl !== undefined) {
          baseUrl = sanitizeUrl(input.baseUrl)
        }
        if (input.model !== undefined) {
          model = input.model.trim()
        }
        if (input.apiKey === null) {
          apiKey = ''
        } else if (typeof input.apiKey === 'string' && input.apiKey.trim() !== '') {
          apiKey = input.apiKey.trim()
        }
        const resolvedBase = baseUrl || preset.baseUrl
        const resolvedModel = model || preset.model
        config = await this.resolveFor(
          { provider, baseUrl: resolvedBase, model: resolvedModel },
          apiKey,
          preset
        )
      } else {
        config = await this.getResolved()
      }
      if (!config.usable) {
        const reason =
          config.preset.needsKey && !config.hasKey
            ? '尚未填写 API Key，请填写后再测试。'
            : '请先填写接口地址和模型名称。'
        return { ok: false, sample: null, error: reason, provider: this.summaryOf(config) }
      }
      const sampleItems: ProviderItem[] = [
        {
          id: 'sample',
          name: 'Agent Monitor',
          description: 'A sidebar panel that shows your agent chats and system usage.'
        }
      ]
      const outputs =
        config.kind === 'free'
          ? await translateWithMyMemory(sampleItems, this.fetchImpl, signal)
          : await translateWithLlm(sampleItems, this.llmConfig(config), this.fetchImpl, signal)
      const output = outputs.get('sample')
      if (!output || !output.description) {
        return { ok: false, sample: null, error: '翻译服务没有返回结果，请检查模型是否可用。', provider: this.summaryOf(config) }
      }
      const sample = `${output.name ?? 'Agent Monitor'}：${output.description}`
      return { ok: true, sample, error: null, provider: this.summaryOf(config) }
    } catch (error) {
      const provider = config ? this.summaryOf(config) : await this.summary()
      return { ok: false, sample: null, error: messageOf(error), provider }
    }
  }

  private llmConfig(config: ResolvedConfig): LlmConfig {
    return { baseUrl: config.baseUrl, model: config.model, apiKey: config.apiKey }
  }

  private async readCache(key: string): Promise<CacheValue | null> {
    if (this.mem.has(key)) {
      return this.mem.get(key) ?? null
    }
    const value = parseCacheValue(await this.storage.get(key))
    this.mem.set(key, value)
    return value
  }

  /**
   * Loads every cached translation into memory once, so searching by Chinese text can
   * match translations cached in an earlier worker run (peek only reads memory).
   */
  async warmCache(): Promise<void> {
    if (this.cacheWarmed) {
      return
    }
    this.cacheWarmed = true
    const keys = (await this.storage.keys()).filter(key => key.startsWith(CACHE_PREFIX))
    for (const key of keys) {
      if (!this.mem.has(key)) {
        this.mem.set(key, parseCacheValue(await this.storage.get(key)))
      }
    }
  }

  private async writeCache(key: string, value: CacheValue): Promise<void> {
    this.mem.set(key, value)
    await this.storage.set(key, { t: value.t, s: value.s, at: value.at })
  }

  private cacheUsable(value: CacheValue | null, config: ResolvedConfig): value is CacheValue {
    if (!value) {
      return false
    }
    // A free machine translation is replaced once a usable LLM provider is configured.
    if (config.kind === 'llm' && config.usable && value.s === 'free') {
      return false
    }
    return true
  }

  private async resolveField(
    kind: 'n' | 'd',
    text: string,
    config: ResolvedConfig,
    force: boolean
  ): Promise<{ zh: string | null; src: 'native' | 'provider' | null; needs: boolean }> {
    const trimmed = text.trim()
    if (!trimmed) {
      return { zh: null, src: null, needs: false }
    }
    if (looksChinese(trimmed)) {
      return { zh: trimmed, src: 'native', needs: false }
    }
    if (!force) {
      const cached = await this.readCache(cacheKey(kind, trimmed))
      if (this.cacheUsable(cached, config)) {
        return { zh: cached.t, src: 'provider', needs: false }
      }
    }
    return { zh: null, src: null, needs: true }
  }

  /** Synchronous best-effort translation from curated text, Chinese source and in-memory cache only. */
  peek(entry: EngineEntry): TranslatedItem {
    const curated = CURATED_ZH[entry.key]
    if (curated) {
      return { key: entry.key, zhName: curated.n, zhDesc: curated.d, trSource: 'curated' }
    }
    const name = this.peekField('n', entry.name)
    const desc = this.peekField('d', entry.description)
    let trSource: TrSource = null
    if (name.src === 'provider' || desc.src === 'provider') {
      trSource = 'provider'
    } else if ((name.src || !entry.name.trim()) && (desc.src || !entry.description.trim()) && (name.src || desc.src)) {
      trSource = 'native'
    }
    return { key: entry.key, zhName: name.zh, zhDesc: desc.zh, trSource }
  }

  private peekField(kind: 'n' | 'd', text: string): { zh: string | null; src: 'native' | 'provider' | null } {
    const trimmed = text.trim()
    if (!trimmed) {
      return { zh: null, src: null }
    }
    if (looksChinese(trimmed)) {
      return { zh: trimmed, src: 'native' }
    }
    const cached = this.mem.get(cacheKey(kind, trimmed))
    if (cached) {
      return { zh: cached.t, src: 'provider' }
    }
    return { zh: null, src: null }
  }

  /** Read-only: curated Chinese, already-cached translations, or native Chinese text. */
  async attach(entries: EngineEntry[]): Promise<Map<string, TranslatedItem>> {
    const config = await this.getResolved()
    const results = new Map<string, TranslatedItem>()
    for (const entry of entries) {
      const curated = CURATED_ZH[entry.key]
      if (curated) {
        results.set(entry.key, { key: entry.key, zhName: curated.n, zhDesc: curated.d, trSource: 'curated' })
        continue
      }
      const name = await this.resolveField('n', entry.name, config, false)
      const desc = await this.resolveField('d', entry.description, config, false)
      let trSource: TrSource = null
      if (name.src === 'provider' || desc.src === 'provider') {
        trSource = 'provider'
      } else if ((name.src || !entry.name.trim()) && (desc.src || !entry.description.trim()) && (name.src || desc.src)) {
        trSource = 'native'
      }
      results.set(entry.key, { key: entry.key, zhName: name.zh, zhDesc: desc.zh, trSource })
    }
    return results
  }

  /**
   * Translates what is missing for these entries. Never throws for provider failures:
   * the error is returned alongside whatever succeeded (including partial MyMemory results).
   */
  async translate(entries: EngineEntry[], force = false, signal?: AbortSignal): Promise<TranslateResult> {
    const config = await this.getResolved()
    const provider = this.summaryOf(config)
    type Pending = {
      id: string
      key: string
      name?: string
      description?: string
      nameField: { zh: string | null; src: 'native' | 'provider' | null; needs: boolean }
      descField: { zh: string | null; src: 'native' | 'provider' | null; needs: boolean }
    }
    const results = new Map<string, TranslatedItem>()
    const pending: Pending[] = []

    for (const entry of entries) {
      const curated = CURATED_ZH[entry.key]
      if (curated) {
        results.set(entry.key, { key: entry.key, zhName: curated.n, zhDesc: curated.d, trSource: 'curated' })
        continue
      }
      const nameField = await this.resolveField('n', entry.name, config, force)
      const descField = await this.resolveField('d', entry.description, config, force)
      if (nameField.needs || descField.needs) {
        pending.push({ id: entry.key, key: entry.key, nameField, descField })
      } else {
        let trSource: TrSource = null
        if (nameField.src === 'provider' || descField.src === 'provider') {
          trSource = 'provider'
        } else if ((nameField.src || !entry.name.trim()) && (descField.src || !entry.description.trim()) && (nameField.src || descField.src)) {
          trSource = 'native'
        }
        results.set(entry.key, { key: entry.key, zhName: nameField.zh, zhDesc: descField.zh, trSource })
      }
    }

    let error: { code: string; message: string } | null = null
    if (pending.length > 0) {
      if (!config.usable) {
        const message =
          config.preset.needsKey && !config.hasKey
            ? `「${config.label}」尚未填写 API Key。请打开设置填写，或改用免费机翻。`
            : `「${config.label}」尚未配置完整，请打开设置填写接口地址与模型名称。`
        error = { code: 'not_configured', message }
      } else {
        const entriesByKey = new Map(entries.map(entry => [entry.key, entry]))
        const requestItems: ProviderItem[] = pending.map(item => {
          const entry = entriesByKey.get(item.key)
          const request: ProviderItem = { id: item.id }
          if (item.nameField.needs) {
            request.name = entry?.name ?? ''
          }
          if (item.descField.needs) {
            request.description = entry?.description ?? ''
          }
          return request
        })
        let outputs: Map<string, ProviderResult> | null = null
        try {
          outputs =
            config.kind === 'free'
              ? await translateWithMyMemory(requestItems, this.fetchImpl, signal)
              : await translateWithLlm(requestItems, this.llmConfig(config), this.fetchImpl, signal)
        } catch (thrown) {
          error = { code: codeOf(thrown), message: messageOf(thrown) }
          outputs = partialOf(thrown)
        }
        const stamp = this.now()
        const cacheSource: 'free' | 'llm' = config.kind === 'free' ? 'free' : 'llm'
        for (const item of pending) {
          const output = outputs?.get(item.id)
          const entry = entriesByKey.get(item.key)
          let nameSrc = item.nameField.src
          let zhName = item.nameField.zh
          let descSrc = item.descField.src
          let zhDesc = item.descField.zh
          if (item.nameField.needs && output?.name) {
            zhName = output.name
            nameSrc = 'provider'
            const sourceName = (entry?.name ?? '').trim()
            if (sourceName) {
              await this.writeCache(cacheKey('n', sourceName), { t: output.name, s: cacheSource, at: stamp })
            }
          }
          if (item.descField.needs && output?.description) {
            zhDesc = output.description
            descSrc = 'provider'
            const sourceDesc = (entry?.description ?? '').trim()
            if (sourceDesc) {
              await this.writeCache(cacheKey('d', sourceDesc), { t: output.description, s: cacheSource, at: stamp })
            }
          }
          let trSource: TrSource = null
          if (nameSrc === 'provider' || descSrc === 'provider') {
            trSource = 'provider'
          } else if ((nameSrc || !entry?.name.trim()) && (descSrc || !entry?.description.trim()) && (nameSrc || descSrc)) {
            trSource = 'native'
          }
          results.set(item.key, { key: item.key, zhName, zhDesc, trSource })
        }
      }
    }

    // Entries whose provider call failed without any partial output still get a result item.
    for (const entry of entries) {
      if (!results.has(entry.key)) {
        const curated = CURATED_ZH[entry.key]
        results.set(entry.key, {
          key: entry.key,
          zhName: curated?.n ?? null,
          zhDesc: curated?.d ?? null,
          trSource: curated ? 'curated' : null
        })
      }
    }

    return {
      items: entries.map(entry => results.get(entry.key)).filter((item): item is TranslatedItem => Boolean(item)),
      provider,
      error,
      cacheCount: await this.cacheCount()
    }
  }

  async cacheCount(): Promise<number> {
    const keys = await this.storage.keys()
    return keys.filter(key => key.startsWith(CACHE_PREFIX)).length
  }

  async clearCache(): Promise<boolean> {
    const keys = await this.storage.keys()
    const cacheKeys = keys.filter(key => key.startsWith(CACHE_PREFIX))
    for (const key of cacheKeys) {
      await this.storage.delete(key)
    }
    this.mem.clear()
    return cacheKeys.length > 0
  }
}
