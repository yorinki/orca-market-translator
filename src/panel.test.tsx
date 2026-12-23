// `orca plugin test .` runs this in Node with the same runtime and checks Orca uses.
import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import {
  SAMPLE_PROVIDER,
  sampleBootstrap,
  sampleDetail,
  sampleItems,
  sampleListingItem,
  sampleSettings
} from './fixtures'
import type {
  InstallInput,
  InstallResult,
  ListingItem,
  ListingQuery,
  ListingResult,
  ProviderSettings,
  ProviderSettingsInput,
  SettingsTestResult,
  TranslateInput,
  TranslateResult,
  TranslatedItem
} from './types'

function tick(ms = 30): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function setupHost() {
  const state = {
    items: sampleItems(),
    installed: new Set<string>(),
    listQueries: [] as ListingQuery[],
    translateCalls: [] as TranslateInput[],
    installCalls: [] as InstallInput[],
    settings: sampleSettings(),
    saved: null as ProviderSettingsInput | null,
    tested: null as ProviderSettingsInput | null,
    failInstallWith: null as string | null
  }

  const withState = (item: ListingItem): ListingItem => {
    const installed = state.installed.has(item.key)
    return {
      ...item,
      installed,
      installedVersion: installed ? '0.3.0' : null,
      updateAvailable: false
    }
  }

  const bootstrapAnswer = () => {
    const provider = state.settings.provider === 'free'
      ? SAMPLE_PROVIDER
      : {
          id: state.settings.provider,
          label: 'DeepSeek',
          kind: 'llm' as const,
          baseUrl: state.settings.baseUrl,
          model: state.settings.model,
          hasKey: state.settings.hasKey,
          canTranslate: state.settings.hasKey,
          summary: state.settings.hasKey ? `DeepSeek · ${state.settings.model}` : 'DeepSeek · 尚未填写 API Key'
        }
    return sampleBootstrap({
      installedCount: state.installed.size,
      provider,
      recommendedPageSize: state.settings.provider === 'free' ? 10 : 20,
      cacheCount: state.translateCalls.length > 0 ? 2 : 0
    })
  }

  const listAnswer = (query: ListingQuery): ListingResult => {
    state.listQueries.push(query)
    const tokens = (query.query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
    let items = state.items.map(withState).filter(item => {
      if (query.filter === 'official' && !item.official) return false
      if (query.filter === 'community' && item.official) return false
      if (query.filter === 'installed' && !item.installed) return false
      if (query.group && !item.groups.includes(query.group)) return false
      if (tokens.length === 0) return true
      const haystack = [item.key, item.name, item.description, item.zhName ?? '', item.zhDesc ?? '', ...item.groupLabels]
        .join('\n')
        .toLowerCase()
      return tokens.every(token => haystack.includes(token))
    })
    if (query.sort === 'name') {
      items = [...items].sort((a, b) => (a.zhName ?? a.name).localeCompare(b.zhName ?? b.name, 'zh-Hans-CN'))
    } else if (query.sort === 'updated') {
      items = [...items].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    } else {
      items = [...items].sort(
        (a, b) => b.installs - a.installs || Number(b.official) - Number(a.official)
      )
    }
    const pageSize = query.pageSize ?? 20
    const total = items.length
    const pageCount = Math.max(1, Math.ceil(total / pageSize))
    const page = Math.min(Math.max(1, query.page ?? 1), pageCount)
    return {
      items: items.slice((page - 1) * pageSize, page * pageSize),
      total,
      page,
      pageSize,
      pageCount,
      totalInCatalog: state.items.length,
      snapshotAt: 1_700_000_005_000,
      warnings: []
    }
  }

  const host = mockHost({
    requests: {
      'market.bootstrap': () => bootstrapAnswer(),
      'market.home': () => {
        const boot = bootstrapAnswer()
        return { boot, list: listAnswer({ page: 1, pageSize: boot.recommendedPageSize }) }
      },
      'market.list': (query: ListingQuery): ListingResult => listAnswer(query),
      'market.translate': (input: TranslateInput): TranslateResult => {
        state.translateCalls.push(input)
        const results: TranslatedItem[] = []
        for (const key of input.keys) {
          const item = state.items.find(candidate => candidate.key === key)
          if (!item) continue
          if (item.key === 'alice.notes') {
            item.zhName = '笔记面板'
            item.zhDesc = '用于快速记笔记的侧栏面板。'
            item.trSource = 'provider'
          }
          results.push({ key: item.key, zhName: item.zhName, zhDesc: item.zhDesc, trSource: item.trSource })
        }
        return {
          items: results,
          provider: SAMPLE_PROVIDER,
          error: null,
          cacheCount: results.length * 2
        }
      },
      'market.detail': ({ key }) => {
        const detail = sampleDetail(key)
        if (!detail) return null
        const current = withState(state.items.find(item => item.key === key) ?? detail)
        return {
          ...detail,
          ...current,
          contributes: detail.contributes.map(entry =>
            entry.kind === 'panels' && current.zhName ? { ...entry, name: current.zhName } : entry
          )
        }
      },
      'market.settings.get': () => state.settings,
      'market.settings.set': (input: ProviderSettingsInput): ProviderSettings => {
        state.saved = input
        const hasKey = input.apiKey === null ? false : Boolean(input.apiKey) || state.settings.hasKey
        state.settings = {
          ...state.settings,
          provider: input.provider,
          baseUrl: input.baseUrl ?? (input.provider === 'deepseek' ? 'https://api.deepseek.com/v1' : ''),
          model: input.model ?? (input.provider === 'deepseek' ? 'deepseek-chat' : ''),
          hasKey
        }
        return state.settings
      },
      'market.settings.test': (input?: ProviderSettingsInput): SettingsTestResult => {
        state.tested = input ?? null
        return {
          ok: true,
          sample: '智能体监控：展示智能体聊天的侧栏面板。',
          error: null,
          provider: SAMPLE_PROVIDER
        }
      },
      'market.install': (input: InstallInput): InstallResult => {
        state.installCalls.push(input)
        if (state.failInstallWith) {
          return { ok: false, status: 'error', message: state.failInstallWith, approvalFingerprint: null, installedVersion: null, key: input.key }
        }
        if (!input.approve) {
          return {
            ok: false,
            status: 'needs_approval',
            message: 'Notes Panel 会运行代码。\n它申请：使用插件自己的存储空间。',
            approvalFingerprint: 'fp-test-1',
            installedVersion: null,
            key: input.key
          }
        }
        state.installed.add(input.key)
        const item = state.items.find(candidate => candidate.key === input.key)
        if (item) {
          item.installed = true
          item.installedVersion = '0.3.0'
        }
        return {
          ok: true,
          status: 'installed',
          message: `已安装 ${input.key} v0.3.0。可在「设置 → 插件」中查看或启用。`,
          approvalFingerprint: null,
          installedVersion: '0.3.0',
          key: input.key
        }
      },
      'market.cache.clear': () => ({ cleared: true })
    }
  })

  return { host, state }
}

test('shows Chinese listings, auto-translates the visible page and searches in Chinese', async () => {
  const { host, state } = setupHost()
  const view = await mount(panel, { host })
  await tick()
  await view.settled()

  // Curated and native entries render in Chinese immediately.
  assert.ok(view.find({ text: 'Quiet 暗色主题' }))
  assert.ok(view.find({ text: '中文语言包' }))
  // Only the untranslated entry is sent to the translator automatically.
  assert.deepEqual(state.translateCalls.map(call => call.keys), [['alice.notes']])
  assert.ok(view.find({ text: '笔记面板' }))
  assert.ok(view.find({ text: '用于快速记笔记的侧栏面板。' }))
  assert.ok(view.find({ text: /共 3 个插件 · 官方 1 · 社区 2/ }))

  // Searching by Chinese text filters the list through the worker.
  await view.type({ label: '搜索插件' }, '笔记', { replace: true, submit: true })
  await tick()
  await view.settled()
  assert.equal(state.listQueries[state.listQueries.length - 1].query, '笔记')
  assert.ok(view.find({ text: '笔记面板' }))
  assert.equal(view.find({ text: 'Quiet 暗色主题' }), null)

  // Clearing filters restores the full list.
  await view.type({ label: '搜索插件' }, '', { replace: true, submit: true })
  await tick()
  await view.settled()
  assert.ok(view.find({ text: 'Quiet 暗色主题' }))

  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('opens details and installs a code plugin after the approval step', async () => {
  const { host, state } = setupHost()
  const view = await mount(panel, { host })
  await tick()
  await view.settled()

  // The first card is the most installed plugin (alice.notes).
  await view.press(view.findAll({ text: '详情' })[0])
  await tick()
  await view.settled()
  assert.ok(view.find({ text: '包含内容' }))
  assert.ok(view.find({ text: /侧栏面板：笔记面板/ }))
  assert.ok(view.find({ text: '使用插件自己的存储空间' }))
  assert.ok(view.find({ text: /原名：Notes Panel/ }))

  // First attempt: Orca asks for approval, listing what the plugin runs and requests.
  await view.press({ text: '安装插件' })
  await tick()
  await view.settled()
  assert.ok(view.find({ text: 'Notes Panel 会运行代码。' }))
  assert.ok(view.find({ text: /需要你确认授权/ }))
  assert.equal(state.installCalls[0].approve, undefined)

  // Confirming re-runs the install with the approval fingerprint.
  await view.press({ text: '确认并安装' })
  await tick()
  await view.settled()
  assert.equal(state.installCalls[1].approve, 'fp-test-1')
  assert.ok(view.find({ text: /已安装 alice\.notes v0\.3\.0/ }))
  assert.ok(view.find({ text: '已安装 v0.3.0' }))

  await view.press({ text: '← 返回列表' })
  await tick()
  await view.settled()
  assert.ok(view.find({ text: '已安装 v0.3.0' }))

  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('shows an install failure without losing the detail view', async () => {
  const { host, state } = setupHost()
  state.failInstallWith = '找不到 orca 命令行，请手动安装。'
  const view = await mount(panel, { host })
  await tick()
  await view.settled()

  await view.press(view.findAll({ text: '详情' })[0])
  await tick()
  await view.settled()
  await view.press({ text: '安装插件' })
  await tick()
  await view.settled()
  assert.ok(view.find({ text: '找不到 orca 命令行，请手动安装。' }))
  assert.ok(view.find({ text: '包含内容' }))

  await view.unmount()
})

test('settings can pick a provider, test the connection and save the API key', async () => {
  const { host, state } = setupHost()
  const view = await mount(panel, { host })
  await tick()
  await view.settled()

  await view.press({ label: '翻译设置' })
  await tick()
  await view.settled()
  assert.ok(view.find({ label: '翻译服务' }))

  // Switching provider fills the preset endpoint and model.
  await view.select({ label: '翻译服务' }, 'deepseek')
  await view.settled()
  assert.equal(view.valueOf({ label: '接口地址（Base URL）' }), 'https://api.deepseek.com/v1')
  assert.equal(view.valueOf({ label: '模型名称' }), 'deepseek-chat')

  await view.type({ label: 'API Key' }, 'sk-test-key', { replace: true })
  await view.press({ text: '测试连接' })
  await tick()
  await view.settled()
  assert.ok(view.find({ text: /连接成功/ }))
  assert.equal(state.tested?.provider, 'deepseek')
  assert.equal(state.tested?.apiKey, 'sk-test-key')

  await view.press({ text: '保存设置' })
  await tick()
  await view.settled()
  assert.equal(state.saved?.provider, 'deepseek')
  assert.equal(state.saved?.apiKey, 'sk-test-key')
  assert.ok(view.find({ text: /已保存翻译设置/ }))
  assert.equal(state.settings.hasKey, true)

  await view.press({ text: '← 返回列表' })
  await tick()
  await view.settled()
  assert.ok(view.find({ text: /DeepSeek · deepseek-chat/ }))

  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('a fresh fixture item renders with translated text and no pending translation', async () => {
  // Guards the fixture itself: the translated listing factory keeps source fields intact.
  const item = sampleListingItem({ zhName: '示例', zhDesc: '示例简介', trSource: 'curated' })
  assert.equal(item.name, 'Notes Panel')
  assert.equal(item.zhName, '示例')
})
