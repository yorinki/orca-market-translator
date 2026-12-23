import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Collapsible,
  EmptyState,
  Grid,
  Heading,
  IconButton,
  Input,
  Link,
  plugin,
  read,
  Row,
  Select,
  Separator,
  set,
  Skeleton,
  Stack,
  Text,
  update,
  type PanelContext
} from 'orca'
import type {
  BootstrapPayload,
  DetailPayload,
  InstallResult,
  ListingFilter,
  ListingItem,
  ListingResult,
  ListingSort,
  ProviderId,
  ProviderPreset,
  ProviderSettings,
  ProviderSettingsInput,
  SettingsTestResult,
  TranslateResult,
  TranslatedItem
} from './types'

type View = 'browse' | 'settings'

type Notice = { tone: 'success' | 'warning' | 'danger' | 'accent'; title?: string; body: string }

type PendingApproval = {
  key: string
  name: string
  catalogId: string
  update: boolean
  fingerprint: string
  message: string
}

type SettingsMessage = { tone: 'success' | 'warning' | 'danger'; text: string }

const viewAtom = atom<View>('browse')
const bootAtom = atom<BootstrapPayload | null>(null)
const loadingAtom = atom(true)
const errorAtom = atom<string | null>(null)
const listAtom = atom<ListingResult | null>(null)
const listLoadingAtom = atom(false)
const trErrorAtom = atom<{ code: string; message: string } | null>(null)
const pendingAtom = atom<Record<string, true>>({})
const noticeAtom = atom<Notice | null>(null)
const approvalAtom = atom<PendingApproval | null>(null)
const installBusyAtom = atom<string | null>(null)

const queryAtom = atom('')
const groupAtom = atom('')
const filterAtom = atom<ListingFilter>('all')
const sortAtom = atom<ListingSort>('popular')

const detailKeyAtom = atom<string | null>(null)
const detailAtom = atom<DetailPayload | null>(null)
const detailLoadingAtom = atom(false)

const settingsAtom = atom<ProviderSettings | null>(null)
const settingsLoadingAtom = atom(false)
const settingsBusyAtom = atom(false)
const settingsMsgAtom = atom<SettingsMessage | null>(null)
const formProviderAtom = atom<ProviderId>('free')
const formBaseUrlAtom = atom('')
const formModelAtom = atom('')
const formKeyAtom = atom('')

let searchTimer: ReturnType<typeof setTimeout> | null = null
let listSeq = 0
let detailSeq = 0

function requestErrorMessage(error: unknown): string {
  const record = error as { code?: unknown; message?: unknown } | null
  const code = record && typeof record.code === 'string' ? record.code : ''
  const message = record && typeof record.message === 'string' ? record.message : String(error)
  if (code === 'timeout') {
    return '请求超时。翻译或安装可能需要更长时间，请检查网络后重试。'
  }
  if (code === 'unknown_method' || code === 'unavailable') {
    return '插件后台尚未就绪，请稍后重试。'
  }
  return message || '请求失败。'
}

function formatCompact(value: number): string {
  if (value >= 10_000) {
    return `${(value / 10_000).toFixed(1)} 万`
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1)}k`
  }
  return String(value)
}

function formatDate(timestamp: number | null): string {
  if (!timestamp) {
    return ''
  }
  const date = new Date(timestamp)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function formatDateTime(timestamp: number | null): string {
  if (!timestamp) {
    return ''
  }
  const date = new Date(timestamp)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${formatDate(timestamp)} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function needsTranslation(item: { name: string; description: string; zhName: string | null; zhDesc: string | null }): boolean {
  return (Boolean(item.name.trim()) && !item.zhName) || (Boolean(item.description.trim()) && !item.zhDesc)
}

function trLabel(trSource: ListingItem['trSource'], zhDesc: string | null): string | null {
  if (trSource === 'curated') {
    return '内置译文'
  }
  if (trSource === 'provider' && zhDesc) {
    return '自动翻译'
  }
  return null
}

function addPending(keys: string[]): void {
  update(pendingAtom, pending => {
    const next = { ...pending }
    for (const key of keys) {
      next[key] = true
    }
    return next
  })
}

function removePending(keys: string[]): void {
  update(pendingAtom, pending => {
    const next = { ...pending }
    for (const key of keys) {
      delete next[key]
    }
    return next
  })
}

function applyTranslations(items: TranslatedItem[]): void {
  if (items.length === 0) {
    return
  }
  const byKey = new Map(items.map(item => [item.key, item]))
  update(listAtom, list => {
    if (!list) {
      return list
    }
    let changed = false
    const nextItems = list.items.map(item => {
      const translated = byKey.get(item.key)
      if (!translated) {
        return item
      }
      changed = true
      return { ...item, zhName: translated.zhName, zhDesc: translated.zhDesc, trSource: translated.trSource }
    })
    return changed ? { ...list, items: nextItems } : list
  })
  update(detailAtom, detail => {
    if (!detail) {
      return detail
    }
    const translated = byKey.get(detail.key)
    return translated
      ? { ...detail, zhName: translated.zhName, zhDesc: translated.zhDesc, trSource: translated.trSource }
      : detail
  })
}

async function translateKeys(keys: string[], force = false): Promise<TranslateResult | null> {
  const unique = [...new Set(keys)]
  if (unique.length === 0) {
    return null
  }
  addPending(unique)
  try {
    const result = await plugin.request(
      'market.translate',
      force ? { keys: unique, force: true } : { keys: unique },
      { timeoutMs: 120_000 }
    )
    applyTranslations(result.items)
    set(trErrorAtom, result.error)
    update(bootAtom, boot => (boot ? { ...boot, provider: result.provider, cacheCount: result.cacheCount } : boot))
    return result
  } catch (error) {
    set(trErrorAtom, {
      code: (error as { code?: string } | null)?.code ?? 'request_failed',
      message: requestErrorMessage(error)
    })
    return null
  } finally {
    removePending(unique)
  }
}

function autoTranslate(items: ListingItem[]): void {
  const pending = read(pendingAtom)
  const keys = items.filter(item => needsTranslation(item) && !pending[item.key]).map(item => item.key)
  if (keys.length > 0) {
    void translateKeys(keys)
  }
}

function applyListing(result: ListingResult): void {
  set(listAtom, result)
  autoTranslate(result.items)
}

async function loadPage(page: number): Promise<void> {
  const seq = ++listSeq
  set(listLoadingAtom, true)
  set(errorAtom, null)
  try {
    const boot = read(bootAtom)
    const result = await plugin.request('market.list', {
      query: read(queryAtom),
      group: read(groupAtom),
      filter: read(filterAtom),
      sort: read(sortAtom),
      page,
      pageSize: boot?.recommendedPageSize ?? 20
    })
    if (seq !== listSeq) {
      return
    }
    applyListing(result)
  } catch (error) {
    if (seq === listSeq) {
      set(errorAtom, requestErrorMessage(error))
    }
  } finally {
    if (seq === listSeq) {
      set(listLoadingAtom, false)
    }
  }
}

async function loadBootstrap(force: boolean): Promise<BootstrapPayload | null> {
  const boot = await plugin.request('market.bootstrap', { refresh: force })
  set(bootAtom, boot)
  return boot
}

async function initialLoad(): Promise<void> {
  const seq = ++listSeq
  set(loadingAtom, true)
  set(errorAtom, null)
  try {
    // One request for the first screen, so the catalog list arrives with the header.
    const home = await plugin.request('market.home', { refresh: false })
    set(bootAtom, home.boot)
    if (seq === listSeq) {
      applyListing(home.list)
    }
  } catch (error) {
    set(errorAtom, requestErrorMessage(error))
  } finally {
    set(loadingAtom, false)
    set(listLoadingAtom, false)
  }
}

async function refreshAll(): Promise<void> {
  set(listLoadingAtom, true)
  set(errorAtom, null)
  try {
    await loadBootstrap(true)
    await loadPage(read(listAtom)?.page ?? 1)
  } catch (error) {
    set(errorAtom, requestErrorMessage(error))
    set(listLoadingAtom, false)
  }
}

function runSearch(): void {
  if (searchTimer !== null) {
    clearTimeout(searchTimer)
    searchTimer = null
  }
  void loadPage(1)
}

function scheduleSearch(value: string): void {
  set(queryAtom, value)
  if (searchTimer !== null) {
    clearTimeout(searchTimer)
  }
  searchTimer = setTimeout(() => {
    searchTimer = null
    void loadPage(1)
  }, 350)
}

function clearFilters(): void {
  set(queryAtom, '')
  set(groupAtom, '')
  set(filterAtom, 'all')
  set(sortAtom, 'popular')
  void loadPage(1)
}

function openDetail(key: string): void {
  const seq = ++detailSeq
  set(detailKeyAtom, key)
  set(detailAtom, null)
  set(detailLoadingAtom, true)
  void plugin
    .request('market.detail', { key })
    .then(result => {
      if (seq !== detailSeq) {
        return
      }
      set(detailAtom, result)
      set(detailLoadingAtom, false)
      if (result && needsTranslation(result)) {
        void translateKeys([key])
      }
    })
    .catch(error => {
      if (seq !== detailSeq) {
        return
      }
      set(detailLoadingAtom, false)
      set(noticeAtom, { tone: 'danger', title: '无法读取插件详情', body: requestErrorMessage(error) })
    })
}

function closeDetail(): void {
  detailSeq += 1
  set(detailKeyAtom, null)
  set(detailAtom, null)
  set(detailLoadingAtom, false)
}

async function runInstall(item: { key: string; catalogId: string; update: boolean }, approve?: string): Promise<void> {
  set(installBusyAtom, item.key)
  set(noticeAtom, null)
  set(approvalAtom, null)
  try {
    const input = {
      key: item.key,
      catalogId: item.catalogId,
      ...(approve ? { approve } : {}),
      ...(item.update ? { update: true } : {})
    }
    const result: InstallResult = await plugin.request('market.install', input, { timeoutMs: 118_000 })
    if (result.status === 'needs_approval' && result.approvalFingerprint) {
      const current = read(listAtom)?.items.find(candidate => candidate.key === item.key)
      const detail = read(detailAtom)
      const name = detail?.key === item.key ? detail.zhName || detail.name : current?.zhName || current?.name || item.key
      set(approvalAtom, {
        key: item.key,
        name,
        catalogId: item.catalogId,
        update: item.update,
        fingerprint: result.approvalFingerprint,
        message: result.message
      })
      return
    }
    if (result.ok) {
      set(noticeAtom, { tone: 'success', body: result.message })
      await loadBootstrap(false)
      await loadPage(read(listAtom)?.page ?? 1)
      const openKey = read(detailKeyAtom)
      if (openKey === item.key) {
        const seq = ++detailSeq
        try {
          const detail = await plugin.request('market.detail', { key: item.key })
          if (seq === detailSeq) {
            set(detailAtom, detail)
          }
        } catch {
          // The list refresh above already reflects the change.
        }
      }
      return
    }
    set(noticeAtom, { tone: 'danger', title: item.update ? '更新失败' : '安装失败', body: result.message })
  } catch (error) {
    set(noticeAtom, { tone: 'danger', title: '安装失败', body: requestErrorMessage(error) })
  } finally {
    set(installBusyAtom, null)
  }
}

function confirmApproval(): void {
  const pending = read(approvalAtom)
  if (!pending) {
    return
  }
  void runInstall(
    { key: pending.key, catalogId: pending.catalogId, update: pending.update },
    pending.fingerprint
  )
}

async function openSettings(): Promise<void> {
  set(viewAtom, 'settings')
  set(settingsMsgAtom, null)
  set(settingsLoadingAtom, true)
  try {
    const settings = await plugin.request('market.settings.get')
    set(settingsAtom, settings)
    set(formProviderAtom, settings.provider)
    set(formBaseUrlAtom, settings.baseUrl)
    set(formModelAtom, settings.model)
    set(formKeyAtom, '')
  } catch (error) {
    set(settingsMsgAtom, { tone: 'danger', text: requestErrorMessage(error) })
  } finally {
    set(settingsLoadingAtom, false)
  }
}

function leaveSettings(): void {
  set(viewAtom, 'browse')
  set(settingsMsgAtom, null)
}

function presetOf(settings: ProviderSettings | null, id: ProviderId): ProviderPreset | null {
  return settings?.presets.find(preset => preset.id === id) ?? null
}

function chooseProvider(id: ProviderId): void {
  const settings = read(settingsAtom)
  set(formProviderAtom, id)
  set(formKeyAtom, '')
  set(settingsMsgAtom, null)
  if (id === 'free') {
    set(formBaseUrlAtom, '')
    set(formModelAtom, '')
    return
  }
  const preset = presetOf(settings, id)
  set(formBaseUrlAtom, preset?.baseUrl ?? '')
  set(formModelAtom, preset?.model ?? '')
}

function settingsInputFromForm(): ProviderSettingsInput {
  const provider = read(formProviderAtom)
  const input: ProviderSettingsInput = { provider }
  if (provider !== 'free') {
    input.baseUrl = read(formBaseUrlAtom)
    input.model = read(formModelAtom)
    const key = read(formKeyAtom).trim()
    if (key) {
      input.apiKey = key
    }
  }
  return input
}

async function syncAfterSettingsChange(): Promise<void> {
  const boot = await loadBootstrap(false)
  // The free provider recommends smaller pages; moving to or from it changes page size.
  const pageSize = boot?.recommendedPageSize ?? 20
  const current = read(listAtom)
  if (!current || current.pageSize !== pageSize) {
    await loadPage(1)
  } else {
    await loadPage(current.page)
  }
}

async function saveSettings(): Promise<void> {
  if (read(settingsBusyAtom)) {
    return
  }
  set(settingsBusyAtom, true)
  set(settingsMsgAtom, null)
  try {
    const saved = await plugin.request('market.settings.set', settingsInputFromForm())
    set(settingsAtom, saved)
    set(formProviderAtom, saved.provider)
    set(formBaseUrlAtom, saved.baseUrl)
    set(formModelAtom, saved.model)
    set(formKeyAtom, '')
    set(settingsMsgAtom, { tone: 'success', text: '已保存翻译设置，返回列表后会按新服务自动翻译。' })
    await syncAfterSettingsChange()
  } catch (error) {
    set(settingsMsgAtom, { tone: 'danger', text: requestErrorMessage(error) })
  } finally {
    set(settingsBusyAtom, false)
  }
}

async function testSettings(): Promise<void> {
  if (read(settingsBusyAtom)) {
    return
  }
  set(settingsBusyAtom, true)
  set(settingsMsgAtom, null)
  try {
    const result: SettingsTestResult = await plugin.request('market.settings.test', settingsInputFromForm(), {
      timeoutMs: 60_000
    })
    if (result.ok) {
      set(settingsMsgAtom, { tone: 'success', text: `连接成功！示例译文 → ${result.sample ?? ''}` })
    } else {
      set(settingsMsgAtom, { tone: 'danger', text: result.error ?? '测试失败，请检查设置。' })
    }
  } catch (error) {
    set(settingsMsgAtom, { tone: 'danger', text: requestErrorMessage(error) })
  } finally {
    set(settingsBusyAtom, false)
  }
}

async function clearSavedKey(): Promise<void> {
  if (read(settingsBusyAtom)) {
    return
  }
  set(settingsBusyAtom, true)
  set(settingsMsgAtom, null)
  try {
    const provider = read(formProviderAtom)
    const saved = await plugin.request('market.settings.set', { provider, apiKey: null })
    set(settingsAtom, saved)
    set(formKeyAtom, '')
    set(settingsMsgAtom, { tone: 'success', text: '已清除该服务保存的 API Key。' })
  } catch (error) {
    set(settingsMsgAtom, { tone: 'danger', text: requestErrorMessage(error) })
  } finally {
    set(settingsBusyAtom, false)
  }
}

async function clearCache(): Promise<void> {
  if (read(settingsBusyAtom)) {
    return
  }
  set(settingsBusyAtom, true)
  set(settingsMsgAtom, null)
  try {
    const result = await plugin.request('market.cache.clear')
    update(bootAtom, boot => (boot ? { ...boot, cacheCount: 0 } : boot))
    set(settingsMsgAtom, {
      tone: 'success',
      text: result.cleared ? '已清除全部缓存的机器译文。' : '当前没有缓存的机器译文。'
    })
  } catch (error) {
    set(settingsMsgAtom, { tone: 'danger', text: requestErrorMessage(error) })
  } finally {
    set(settingsBusyAtom, false)
  }
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function NoticeView({ notice }: { notice: Notice }) {
  return (
    <Callout tone={notice.tone} title={notice.title}>
      <Stack gap="xs">
        <Text size="sm">{notice.body}</Text>
        <Row>
          <Button size="xs" variant="ghost" onPress={() => set(noticeAtom, null)}>
            知道了
          </Button>
        </Row>
      </Stack>
    </Callout>
  )
}

function ApprovalView({ pending }: { pending: PendingApproval }) {
  const busy = read(installBusyAtom) === pending.key
  const lines = pending.message.split(/\r?\n/).filter(line => line.trim() !== '')
  return (
    <Callout tone="warning" title={`「${pending.name}」需要你确认授权`}>
      <Stack gap="sm">
        <Box maxHeight={220} scroll="y" gap="xs">
          {lines.map((line, index) => (
            <Text key={`line-${index}`} size="xs">
              {line}
            </Text>
          ))}
        </Box>
        <Row gap="xs">
          <Button size="xs" tone="accent" disabled={busy} onPress={confirmApproval}>
            {busy ? '正在安装…' : pending.update ? '确认并更新' : '确认并安装'}
          </Button>
          <Button size="xs" variant="ghost" disabled={busy} onPress={() => set(approvalAtom, null)}>
            取消
          </Button>
        </Row>
      </Stack>
    </Callout>
  )
}

function Header() {
  const view = read(viewAtom)
  const boot = read(bootAtom)
  const detailKey = read(detailKeyAtom)
  if (view === 'settings') {
    return (
      <Stack gap="xs">
        <Row>
          <Button size="xs" variant="ghost" onPress={leaveSettings}>
            ← 返回列表
          </Button>
        </Row>
        <Heading level={2}>翻译设置</Heading>
      </Stack>
    )
  }
  if (detailKey !== null) {
    return (
      <Stack gap="xs">
        <Row>
          <Button size="xs" variant="ghost" onPress={closeDetail}>
            ← 返回列表
          </Button>
        </Row>
        <Heading level={2}>插件详情</Heading>
      </Stack>
    )
  }
  return (
    <Stack gap="xs">
      <Row justify="between" align="center" gap="sm">
        <Heading level={2}>插件市场</Heading>
        <Row gap="xs" align="center">
          <IconButton
            icon="refresh"
            label="刷新插件目录"
            tooltip="重新读取 Orca 已拉取的插件目录"
            variant="ghost"
            size="sm"
            disabled={read(listLoadingAtom)}
            onPress={() => void refreshAll()}
          />
          <IconButton
            icon="settings"
            label="翻译设置"
            tooltip="翻译设置"
            variant="ghost"
            size="sm"
            onPress={() => void openSettings()}
          />
        </Row>
      </Row>
      {boot ? (
        <Text muted size="xs">
          {`共 ${boot.total} 个插件 · 官方 ${boot.officialCount} · 社区 ${boot.communityCount} · 已安装 ${boot.installedCount} · 翻译：${boot.provider.summary}`}
        </Text>
      ) : null}
    </Stack>
  )
}

function ListingCard({ item }: { item: ListingItem }) {
  const pending = read(pendingAtom)[item.key] === true
  const busy = read(installBusyAtom) === item.key
  const isUpdate = item.installed && item.updateAvailable
  const title = item.zhName || item.name
  const showOriginalName = Boolean(item.zhName && item.zhName !== item.name)
  const description = item.zhDesc || item.description
  const tr = trLabel(item.trSource, item.zhDesc)
  return (
    <Box border radius="md" padding="sm" background="card" gap="xs">
      <Row justify="between" align="start" gap="sm">
        <Stack gap="none">
          <Text weight="semibold">{title}</Text>
          {showOriginalName ? (
            <Text muted size="xs">
              {item.name}
            </Text>
          ) : null}
        </Stack>
        {item.installed && !isUpdate ? (
          <Badge tone="success">已安装</Badge>
        ) : (
          <Button
            size="xs"
            variant={item.installed ? 'outline' : 'solid'}
            tone="accent"
            disabled={busy || read(installBusyAtom) !== null}
            onPress={() => void runInstall({ key: item.key, catalogId: item.catalogId, update: isUpdate })}
          >
            {busy ? (isUpdate ? '更新中…' : '安装中…') : isUpdate ? '更新' : '安装'}
          </Button>
        )}
      </Row>
      <Row gap="xs" wrap align="center">
        {item.official ? <Badge tone="accent">官方</Badge> : null}
        {item.installed ? <Badge tone="success">{`已安装 v${item.installedVersion ?? item.version}`}</Badge> : null}
        {isUpdate ? <Badge tone="warning">{`可更新到 v${item.version}`}</Badge> : null}
        {item.groupLabels.map(label => (
          <Badge key={label} tone="neutral">
            {label}
          </Badge>
        ))}
      </Row>
      {description ? (
        <Text size="sm">{description}</Text>
      ) : (
        <Text muted size="sm">
          暂无简介
        </Text>
      )}
      <Row justify="between" align="center" gap="xs" wrap>
        <Text muted size="xs">
          {[`↓ ${formatCompact(item.installs)}`, `v${item.version}`, pending ? '翻译中…' : tr].filter(Boolean).join(' · ')}
        </Text>
        <Button size="xs" variant="ghost" onPress={() => openDetail(item.key)}>
          详情
        </Button>
      </Row>
    </Box>
  )
}

function Pagination({ list, busy }: { list: ListingResult; busy: boolean }) {
  const canPrev = list.page > 1 && !busy
  const canNext = list.page < list.pageCount && !busy
  return (
    <Row justify="between" align="center" gap="xs" wrap>
      <Text muted size="xs">
        {`第 ${list.page} / ${list.pageCount} 页 · 共 ${list.total} 个结果`}
      </Text>
      {list.pageCount > 1 ? (
        <Row gap="xs">
          <Button size="xs" variant="outline" disabled={!canPrev} onPress={() => void loadPage(list.page - 1)}>
            上一页
          </Button>
          <Button size="xs" variant="outline" disabled={!canNext} onPress={() => void loadPage(list.page + 1)}>
            下一页
          </Button>
        </Row>
      ) : null}
    </Row>
  )
}

function BrowseView() {
  const boot = read(bootAtom)
  const loading = read(loadingAtom)
  const error = read(errorAtom)
  const list = read(listAtom)
  const listLoading = read(listLoadingAtom)
  const trError = read(trErrorAtom)
  const pending = read(pendingAtom)
  const notice = read(noticeAtom)
  const approval = read(approvalAtom)
  const query = read(queryAtom)
  const group = read(groupAtom)
  const filter = read(filterAtom)
  const sort = read(sortAtom)
  const pendingCount = Object.keys(pending).length

  if (loading && !boot) {
    return (
      <Stack gap="sm">
        <Skeleton label="正在读取插件市场目录" lines={3} />
        <Skeleton shape="block" label="加载中" />
      </Stack>
    )
  }

  if (error && !boot) {
    return (
      <Stack gap="sm">
        <Callout tone="danger" title="无法读取插件市场">
          <Stack gap="sm">
            <Text size="sm">{error}</Text>
            <Row>
              <Button size="xs" onPress={() => void initialLoad()}>
                重试
              </Button>
            </Row>
          </Stack>
        </Callout>
      </Stack>
    )
  }

  const warnings = list?.warnings ?? boot?.warnings ?? []
  const filterOptions = [
    { value: 'all', label: `全部（${boot?.total ?? 0}）` },
    { value: 'official', label: `官方（${boot?.officialCount ?? 0}）` },
    { value: 'community', label: `社区（${boot?.communityCount ?? 0}）` },
    { value: 'installed', label: `已安装（${boot?.installedCount ?? 0}）` }
  ]
  const sortOptions = [
    { value: 'popular', label: '热门优先' },
    { value: 'name', label: '按名称' },
    { value: 'updated', label: '最近更新' }
  ]

  return (
    <Stack gap="sm">
      {notice ? <NoticeView notice={notice} /> : null}
      {approval ? <ApprovalView pending={approval} /> : null}

      {error ? (
        <Callout tone="danger" title="加载插件列表失败">
          <Stack gap="xs">
            <Text size="sm">{error}</Text>
            <Row gap="xs">
              <Button
                size="xs"
                variant="outline"
                onPress={() => {
                  set(errorAtom, null)
                  void loadPage(read(listAtom)?.page ?? 1)
                }}
              >
                重试
              </Button>
            </Row>
          </Stack>
        </Callout>
      ) : null}

      <Row gap="xs" align="center" wrap>
        <Box grow minWidth={160}>
          <Input
            label="搜索插件"
            labelHidden
            type="search"
            placeholder="搜索插件（中英文均可）"
            value={query}
            onChange={value => scheduleSearch(value)}
            onSubmit={() => runSearch()}
          />
        </Box>
        <Button size="sm" variant="outline" icon="search" onPress={runSearch}>
          搜索
        </Button>
      </Row>

      <Row gap="xs" align="center" wrap>
        <Box grow minWidth={150}>
          <Select
            label="插件范围"
            labelHidden
            value={filter}
            options={filterOptions}
            onChange={value => {
              set(filterAtom, value as ListingFilter)
              void loadPage(1)
            }}
          />
        </Box>
        <Box grow minWidth={150}>
          <Select
            label="排序方式"
            labelHidden
            value={sort}
            options={sortOptions}
            onChange={value => {
              set(sortAtom, value as ListingSort)
              void loadPage(1)
            }}
          />
        </Box>
      </Row>

      {boot && boot.categories.length > 0 ? (
        <Row gap="xs" wrap align="center">
          <Button
            size="xs"
            variant={group === '' ? 'solid' : 'outline'}
            tone={group === '' ? 'accent' : 'neutral'}
            onPress={() => {
              set(groupAtom, '')
              void loadPage(1)
            }}
          >
            全部分类
          </Button>
          {boot.categories.map(category => (
            <Button
              key={category.key}
              size="xs"
              variant={group === category.key ? 'solid' : 'outline'}
              tone={group === category.key ? 'accent' : 'neutral'}
              onPress={() => {
                set(groupAtom, group === category.key ? '' : category.key)
                void loadPage(1)
              }}
            >
              {`${category.label} ${category.count}`}
            </Button>
          ))}
        </Row>
      ) : null}

      {boot && !boot.provider.canTranslate ? (
        <Callout tone="warning" title="翻译服务尚未配置完整">
          <Stack gap="xs">
            <Text size="sm">{`当前：${boot.provider.summary}。未配置好之前只显示内置译文，点击「翻译设置」完成配置。`}</Text>
            <Row>
              <Button size="xs" variant="outline" onPress={() => void openSettings()}>
                打开翻译设置
              </Button>
            </Row>
          </Stack>
        </Callout>
      ) : null}

      {trError ? (
        <Callout tone="warning" title="自动翻译未完成">
          <Stack gap="xs">
            <Text size="sm">{trError.message}</Text>
            <Row gap="xs">
              <Button size="xs" variant="outline" onPress={() => void openSettings()}>
                打开翻译设置
              </Button>
              {list && list.items.some(item => needsTranslation(item)) ? (
                <Button
                  size="xs"
                  variant="ghost"
                  onPress={() => void translateKeys(list.items.filter(item => needsTranslation(item)).map(item => item.key))}
                >
                  重试翻译本页
                </Button>
              ) : null}
            </Row>
          </Stack>
        </Callout>
      ) : null}

      {list && list.total > 0 ? <Pagination list={list} busy={listLoading} /> : null}

      {listLoading || pendingCount > 0 ? (
        <Text muted size="xs">
          {pendingCount > 0 ? `正在翻译当前页的 ${pendingCount} 个插件…` : '正在加载…'}
        </Text>
      ) : null}

      {warnings.length > 0 && (!list || list.total === 0) ? (
        <EmptyState title="尚未找到插件目录" description={warnings.join(' ')} icon="package">
          <Row gap="xs">
            <Button size="sm" onPress={() => void refreshAll()}>
              重新读取
            </Button>
          </Row>
        </EmptyState>
      ) : null}

      {list && list.total === 0 && warnings.length === 0 ? (
        <EmptyState title="没有匹配的插件" description="换个关键词，或清除搜索与筛选条件后再试。" icon="search">
          <Row gap="xs">
            <Button size="sm" onPress={clearFilters}>
              清除筛选
            </Button>
          </Row>
        </EmptyState>
      ) : null}

      {list && list.items.length > 0 ? (
        <Grid minItemWidth="md" gap="sm">
          {list.items.map(item => (
            <ListingCard key={item.key} item={item} />
          ))}
        </Grid>
      ) : null}

      {list && list.items.length > 0 ? (
        <Stack gap="xs">
          <Pagination list={list} busy={listLoading} />
          <Text muted size="xs">
            {[boot?.snapshotAt ? `目录更新于 ${formatDateTime(boot.snapshotAt)}` : '', `已缓存 ${boot?.cacheCount ?? 0} 条译文`, '译文只缓存在本机'].filter(Boolean).join(' · ')}
          </Text>
        </Stack>
      ) : null}
    </Stack>
  )
}

function DetailView({ detailKey }: { detailKey: string }) {
  const detail = read(detailAtom)
  const loading = read(detailLoadingAtom)
  const pending = read(pendingAtom)[detailKey] === true
  const busy = read(installBusyAtom) === detailKey

  if (loading) {
    return (
      <Stack gap="sm">
        <Skeleton label="正在读取插件详情" lines={4} />
        <Skeleton shape="block" label="加载中" />
      </Stack>
    )
  }
  if (!detail) {
    return (
      <EmptyState title="找不到这个插件" description="插件目录可能已更新，请返回列表后刷新。" icon="package">
        <Row>
          <Button size="sm" onPress={closeDetail}>
            返回列表
          </Button>
        </Row>
      </EmptyState>
    )
  }

  const title = detail.zhName || detail.name
  const showOriginalName = Boolean(detail.zhName && detail.zhName !== detail.name)
  const description = detail.zhDesc || detail.description
  const isUpdate = detail.installed && detail.updateAvailable
  const tr = trLabel(detail.trSource, detail.zhDesc)
  const metaItems = [
    { label: '插件 ID', value: detail.key, code: true },
    { label: '版本', value: `v${detail.version}` },
    { label: '来源目录', value: detail.catalogName },
    ...(detail.updatedAt ? [{ label: '最近更新', value: formatDate(detail.updatedAt) }] : []),
    { label: '安装量', value: formatCompact(detail.installs) },
    ...(detail.license ? [{ label: '许可证', value: detail.license }] : []),
    ...(detail.minimumOrca ? [{ label: '最低 Orca 版本', value: detail.minimumOrca }] : []),
    ...(detail.releaseCount > 1 ? [{ label: '发布版本数', value: String(detail.releaseCount) }] : []),
    { label: '源码来源', value: detail.sourceLabel, code: true }
  ]
  const capabilityText =
    detail.capabilityLabels.length > 0 ? detail.capabilityLabels.join('、') : '不申请额外的 Orca 能力'

  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Heading level={2}>{title}</Heading>
        {showOriginalName ? (
          <Text muted size="xs">
            {`原名：${detail.name}`}
          </Text>
        ) : null}
        <Row gap="xs" wrap align="center">
          {detail.official ? <Badge tone="accent">官方</Badge> : null}
          {detail.installed ? <Badge tone="success">{`已安装 v${detail.installedVersion ?? detail.version}`}</Badge> : null}
          {isUpdate ? <Badge tone="warning">{`可更新到 v${detail.version}`}</Badge> : null}
          {detail.groupLabels.map(label => (
            <Badge key={label} tone="neutral">
              {label}
            </Badge>
          ))}
        </Row>
      </Stack>

      <Row gap="xs" align="center" wrap>
        {detail.installed && !isUpdate ? (
          <Badge tone="success">已安装</Badge>
        ) : (
          <Button
            size="sm"
            tone="accent"
            variant={detail.installed ? 'outline' : 'solid'}
            disabled={busy || read(installBusyAtom) !== null}
            onPress={() =>
              void runInstall({ key: detail.key, catalogId: detail.catalogId, update: isUpdate })
            }
          >
            {busy ? (isUpdate ? '更新中…' : '安装中…') : isUpdate ? '更新插件' : '安装插件'}
          </Button>
        )}
        {detail.repositoryUrl ? <Link href={detail.repositoryUrl}>{'打开源码仓库 ↗'}</Link> : null}
      </Row>

      <Stack gap="xs">
        <Row gap="xs" align="center" wrap>
          <Heading level={3}>简介</Heading>
          {tr ? <Badge tone={detail.trSource === 'curated' ? 'success' : 'neutral'}>{tr}</Badge> : null}
          {pending ? <Text muted size="xs">翻译中…</Text> : null}
        </Row>
        {description ? <Text size="sm">{description}</Text> : <Text muted size="sm">暂无简介</Text>}
        <Collapsible title="原文">
          <Stack gap="xs">
            <Text size="sm" weight="medium">
              {detail.name}
            </Text>
            <Text muted size="sm">
              {detail.description || '（没有简介）'}
            </Text>
          </Stack>
        </Collapsible>
      </Stack>

      <Separator />

      <Stack gap="xs">
        <Heading level={3}>基本信息</Heading>
        <Box gap="xs">
          {metaItems.map(item => (
            <Row key={item.label} gap="sm" align="start">
              <Box width={110} shrink={false}>
                <Text muted size="xs">
                  {item.label}
                </Text>
              </Box>
              <Box grow>
                {item.code ? (
                  <Text size="xs">{item.value}</Text>
                ) : (
                  <Text size="sm">{item.value}</Text>
                )}
              </Box>
            </Row>
          ))}
        </Box>
      </Stack>

      <Stack gap="xs">
        <Heading level={3}>包含内容</Heading>
        {detail.contributes.length > 0 ? (
          <Stack gap="xs">
            {detail.contributes.slice(0, 40).map((item, index) => (
              <Text key={`${item.kind}-${item.name}-${index}`} size="sm">
                {`· ${item.kindLabel}：${item.name}${item.detail ? `（${item.detail}）` : ''}`}
              </Text>
            ))}
            {detail.contributes.length > 40 ? (
              <Text muted size="xs">{`……以及另外 ${detail.contributes.length - 40} 项`}</Text>
            ) : null}
          </Stack>
        ) : (
          <Text muted size="sm">
            没有列出额外的侧栏面板、命令或编辑器扩展。
          </Text>
        )}
      </Stack>

      <Stack gap="xs">
        <Heading level={3}>权限与能力</Heading>
        <Text size="sm">{capabilityText}</Text>
        {detail.alsoInCatalogs.length > 0 ? (
          <Text muted size="xs">{`同时也收录于：${detail.alsoInCatalogs.join('、')}`}</Text>
        ) : null}
      </Stack>
    </Stack>
  )
}

function SettingsView() {
  const settings = read(settingsAtom)
  const loading = read(settingsLoadingAtom)
  const busy = read(settingsBusyAtom)
  const message = read(settingsMsgAtom)
  const provider = read(formProviderAtom)
  const baseUrl = read(formBaseUrlAtom)
  const model = read(formModelAtom)
  const apiKey = read(formKeyAtom)
  const boot = read(bootAtom)
  const preset = presetOf(settings, provider)

  if (loading && !settings) {
    return <Skeleton label="正在读取翻译设置" lines={4} />
  }

  const isFree = provider === 'free'
  const savedSameProvider = settings?.provider === provider
  const hasSavedKey = Boolean(savedSameProvider && settings?.hasKey)
  const keyPlaceholder = hasSavedKey ? '已保存密钥，留空保持不变' : provider === 'ollama' ? '本地服务可留空' : '粘贴 API Key'
  const providerOptions = (settings?.presets ?? []).map(item => ({ value: item.id, label: item.label }))

  return (
    <Stack gap="md">
      <Callout tone="accent" title="自动翻译是怎么工作的">
        <Text size="sm">
          插件读取 Orca 已经拉取的插件市场目录（官方与社区），只把你正在浏览的插件名称和简介发送给下方选择的翻译服务，译文缓存在本机、同一段文字只翻译一次。官方插件和热门插件自带人工内置译文，无需联网。
        </Text>
      </Callout>

      {message ? (
        <Callout tone={message.tone} title={message.tone === 'success' ? '提示' : '出错了'}>
          <Text size="sm">{message.text}</Text>
        </Callout>
      ) : null}

      <Stack gap="sm">
        <Select label="翻译服务" value={provider} options={providerOptions} disabled={busy} onChange={value => chooseProvider(value as ProviderId)} />
        {preset ? (
          <Text muted size="xs">
            {preset.note}
          </Text>
        ) : null}
        {!isFree ? (
          <Stack gap="sm">
            <Input
              label="接口地址（Base URL）"
              value={baseUrl}
              placeholder="https://api.example.com/v1"
              disabled={busy}
              onChange={value => set(formBaseUrlAtom, value)}
            />
            <Input
              label="模型名称"
              value={model}
              placeholder="例如 deepseek-chat"
              disabled={busy}
              onChange={value => set(formModelAtom, value)}
            />
            <Input
              label="API Key"
              type="password"
              value={apiKey}
              placeholder={keyPlaceholder}
              disabled={busy}
              onChange={value => set(formKeyAtom, value)}
            />
            <Text muted size="xs">
              API Key 保存在 Orca 为本插件提供的加密密钥文件中，不会写进日志，也不会回传给面板；这里只显示是否已保存。
            </Text>
          </Stack>
        ) : null}
        <Row gap="xs" wrap>
          <Button size="sm" tone="accent" disabled={busy} onPress={() => void saveSettings()}>
            {busy ? '处理中…' : '保存设置'}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onPress={() => void testSettings()}>
            测试连接
          </Button>
          {hasSavedKey ? (
            <Button size="sm" variant="ghost" tone="danger" disabled={busy} onPress={() => void clearSavedKey()}>
              清除已保存的密钥
            </Button>
          ) : null}
        </Row>
      </Stack>

      <Separator />

      <Stack gap="xs">
        <Heading level={3}>翻译缓存</Heading>
        <Text muted size="xs">
          {boot ? `当前已缓存 ${boot.cacheCount} 条机器译文。清除后再次浏览会重新调用翻译服务。` : '清除后再次浏览会重新调用翻译服务。'}
        </Text>
        <Row>
          <Button size="sm" variant="outline" tone="danger" disabled={busy} onPress={() => void clearCache()}>
            清除翻译缓存
          </Button>
        </Row>
      </Stack>

      <Separator />

      <Stack gap="xs">
        <Heading level={3}>关于搜索与排序</Heading>
        <Text muted size="xs">
          搜索支持中文和英文：内置译文与已翻译的内容可以直接用中文搜索，尚未翻译的插件可用英文名或英文简介搜索。安装与更新通过本机 Orca 命令行完成，首次安装需要代码的插件时，Orca 会列出它申请的权限并等你确认。
        </Text>
      </Stack>
    </Stack>
  )
}

export function setup(ctx: PanelContext): () => void {
  ctx.subscriptions.push({
    dispose: () => {
      if (searchTimer !== null) {
        clearTimeout(searchTimer)
        searchTimer = null
      }
    }
  })
  void initialLoad()
  return () => {
    if (searchTimer !== null) {
      clearTimeout(searchTimer)
      searchTimer = null
    }
  }
}

export default function Panel() {
  const view = read(viewAtom)
  const detailKey = read(detailKeyAtom)
  const notice = read(noticeAtom)
  const approval = read(approvalAtom)
  return (
    <Stack gap="md">
      <Header />
      {view === 'settings' ? (
        <SettingsView />
      ) : detailKey !== null ? (
        <Stack gap="sm">
          {notice ? <NoticeView notice={notice} /> : null}
          {approval ? <ApprovalView pending={approval} /> : null}
          <DetailView detailKey={detailKey} />
        </Stack>
      ) : (
        <BrowseView />
      )}
    </Stack>
  )
}
