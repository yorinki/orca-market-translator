import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { createWorker, resolveOrcaCli, type CliOutcome } from './worker'
import { fakeOrca, fakeSecrets, fakeStorage, writeOrcaFixture } from './fixtures'

function myMemoryFetch(): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const text = new URL(url).searchParams.get('q') ?? ''
    const body = JSON.stringify({ responseData: { translatedText: `已译 ${text}` }, responseStatus: 200 })
    return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
}

function failingFetch(): typeof fetch {
  return (async () => {
    throw new Error('network disabled in this test')
  }) as typeof fetch
}

test('resolveOrcaCli prefers ORCA_CLI_COMMAND, then the CLI next to Orca, then PATH', () => {
  assert.equal(resolveOrcaCli({ ORCA_CLI_COMMAND: ' X:\\custom\\orca.exe ' }, 'C:\\Orca\\Orca.exe', 'win32'), 'X:\\custom\\orca.exe')
  const dir = mkdtempSync(join(tmpdir(), 'orca-cli-'))
  try {
    const winBin = join(dir, 'resources', 'bin')
    mkdirSync(winBin, { recursive: true })
    writeFileSync(join(winBin, 'orca.exe'), '')
    assert.equal(resolveOrcaCli({}, join(dir, 'Orca.exe'), 'win32'), join(winBin, 'orca.exe'))

    const macBin = join(dir, 'Orca.app', 'Contents', 'Resources', 'bin')
    mkdirSync(macBin, { recursive: true })
    writeFileSync(join(macBin, 'orca'), '')
    const macExe = join(dir, 'Orca.app', 'Contents', 'MacOS', 'Orca')
    assert.equal(resolveOrcaCli({}, macExe, 'darwin'), join(macBin, 'orca'))

    assert.equal(resolveOrcaCli({}, join(dir, 'nowhere', 'Orca'), 'linux'), 'orca')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('bootstrap, list, search, filters, translation and detail work over the fixture catalog', async () => {
  const fixture = writeOrcaFixture()
  try {
    const worker = createWorker(fakeOrca(), { dataDirs: [fixture.dir], fetchImpl: myMemoryFetch() })
    const boot = await worker.bootstrap()
    assert.equal(boot.total, 4)
    assert.equal(boot.officialCount, 1)
    assert.equal(boot.communityCount, 3)
    assert.equal(boot.installedCount, 1)
    assert.equal(boot.provider.id, 'free')
    assert.equal(boot.recommendedPageSize, 10)
    assert.equal(boot.snapshotAt, 1_700_000_005_000)
    assert.deepEqual(boot.warnings, [])
    assert.deepEqual(
      boot.categories.map(category => [category.key, category.label, category.count]),
      [
        ['commands', '命令和面板', 1],
        ['languages', '语言', 1],
        ['translations', '翻译', 1],
        ['editors', '编辑器', 1]
      ]
    )
    assert.deepEqual(boot.catalogs.map(catalog => catalog.name), ['Orca Official Plugins', 'Orca Community Plugins'])

    // Default sort: most installed first. Translations come from attach (curated / native only so far).
    const first = await worker.list({})
    assert.equal(first.total, 4)
    assert.equal(first.totalInCatalog, 4)
    assert.equal(first.pageCount, 1)
    assert.deepEqual(
      first.items.map(item => item.key),
      ['alice.notes', 'stablyai.orca-excalidraw', 'bob.zh-pack', 'carol.syntax']
    )
    const notes = first.items[0]
    assert.equal(notes.installed, true)
    assert.equal(notes.installedVersion, '0.2.0')
    assert.equal(notes.updateAvailable, true)
    assert.equal(notes.zhName, null)
    assert.equal(notes.groupLabels[0], '命令和面板')
    const excalidraw = first.items[1]
    assert.equal(excalidraw.official, true)
    assert.equal(excalidraw.zhName, 'Excalidraw 手绘图')
    assert.equal(excalidraw.trSource, 'curated')

    // Native Chinese text needs no provider call.
    const native = first.items[2]
    assert.equal(native.zhName, '中文语言包')
    assert.equal(native.zhDesc, '完整的中文界面语言包，覆盖全部设置页面。')
    assert.equal(native.trSource, 'native')

    // Translate the two English entries with the free provider.
    const translated = await worker.translate({ keys: ['alice.notes', 'carol.syntax'] })
    assert.equal(translated.error, null)
    assert.equal(translated.provider.id, 'free')
    const notesTr = translated.items.find(item => item.key === 'alice.notes')
    assert.ok(notesTr)
    assert.equal(notesTr.zhName, '已译 Notes Panel')
    assert.equal(notesTr.zhDesc, '已译 A sidebar panel for quick notes.')
    assert.equal(notesTr.trSource, 'provider')
    assert.equal(translated.cacheCount, 4)

    // Chinese and English search both find the translated entry now.
    const zhSearch = await worker.list({ query: '已译 notes' })
    assert.deepEqual(zhSearch.items.map(item => item.key), ['alice.notes'])
    assert.equal(zhSearch.items[0].zhName, '已译 Notes Panel')
    const enSearch = await worker.list({ query: 'carol files' })
    assert.deepEqual(enSearch.items.map(item => item.key), ['carol.syntax'])
    const byId = await worker.list({ query: 'bob.zh' })
    assert.deepEqual(byId.items.map(item => item.key), ['bob.zh-pack'])

    // Filters.
    assert.deepEqual((await worker.list({ filter: 'official' })).items.map(item => item.key), ['stablyai.orca-excalidraw'])
    assert.deepEqual((await worker.list({ filter: 'installed' })).items.map(item => item.key), ['alice.notes'])
    assert.deepEqual((await worker.list({ group: 'languages' })).items.map(item => item.key), ['carol.syntax'])
    assert.deepEqual((await worker.list({ filter: 'community', group: 'translations' })).items.map(item => item.key), ['bob.zh-pack'])
    const collator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' })
    const sortedByName = await worker.list({ sort: 'name' })
    const sortedTitles = sortedByName.items.map(item => item.zhName || item.name)
    assert.deepEqual(sortedTitles, [...sortedTitles].sort((a, b) => collator.compare(a, b)))
    assert.equal(sortedByName.items.length, 4)
    const updated = await worker.list({ sort: 'updated' })
    assert.equal(updated.items[0].key, 'alice.notes')

    // Pagination clamps out-of-range pages.
    const paged = await worker.list({ pageSize: 3, page: 2 })
    assert.equal(paged.pageCount, 2)
    assert.equal(paged.items.length, 1)
    assert.equal(paged.page, 2)
    const clamped = await worker.list({ pageSize: 3, page: 99 })
    assert.equal(clamped.page, 2)

    // Empty result.
    const empty = await worker.list({ query: 'nothing-matches-this' })
    assert.equal(empty.total, 0)
    assert.deepEqual(empty.items, [])

    const detail = await worker.detail('alice.notes')
    assert.ok(detail)
    assert.equal(detail.zhName, '已译 Notes Panel')
    assert.deepEqual(detail.contributes, [{ kind: 'panels', kindLabel: '侧栏面板', name: 'Notes', detail: null }])
    assert.deepEqual(detail.capabilityLabels, ['使用插件自己的存储空间'])
    assert.equal(detail.sourceLabel, 'alice/orca-notes@main')
    assert.equal(detail.releaseCount, 1)
    assert.equal(await worker.detail('missing.key'), null)

    // Force translation asks the provider again; the fake returns the same text.
    const forced = await worker.translate({ keys: ['alice.notes'], force: true })
    assert.equal(forced.error, null)
    assert.equal(forced.items[0].zhName, '已译 Notes Panel')

    // Clearing the cache removes translations and the entry shows untranslated again.
    assert.deepEqual(await worker.cacheClear(), { cleared: true })
    assert.equal((await worker.cacheClear()).cleared, false)
    const afterClear = await worker.list({ query: 'alice' })
    assert.equal(afterClear.items[0].zhName, null)
    assert.equal(afterClear.items[0].zhDesc, null)
    assert.equal(afterClear.items[0].trSource, null)

    const nothing = await worker.translate({ keys: [] })
    assert.deepEqual(nothing.items, [])
    assert.equal(nothing.error, null)
  } finally {
    fixture.cleanup()
  }
})

test('home returns the summary with the first page, and a restarted worker finds cached Chinese translations in search', async () => {
  const fixture = writeOrcaFixture()
  try {
    const storage = fakeStorage()
    const secrets = fakeSecrets()
    const first = createWorker(fakeOrca(storage, secrets), { dataDirs: [fixture.dir], fetchImpl: myMemoryFetch() })
    const home = await first.home()
    assert.equal(home.boot.total, 4)
    assert.equal(home.list.items.length, 4)
    assert.equal(home.list.page, 1)
    assert.equal(home.list.pageSize, 10)
    await first.translate({ keys: ['alice.notes'] })

    // A fresh worker's in-memory cache is empty; a Chinese search warms it from storage.
    const second = createWorker(fakeOrca(storage, secrets), { dataDirs: [fixture.dir], fetchImpl: failingFetch() })
    const found = await second.list({ query: '已译 notes' })
    assert.deepEqual(found.items.map(item => item.key), ['alice.notes'])
    assert.equal(found.items[0].zhName, '已译 Notes Panel')
  } finally {
    fixture.cleanup()
  }
})

test('settings can be read, saved, tested and validated', async () => {
  const fixture = writeOrcaFixture()
  try {
    const storage = fakeStorage()
    const secrets = fakeSecrets()
    const worker = createWorker(fakeOrca(storage, secrets), {
      dataDirs: [fixture.dir],
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/chat/completions')) {
          const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] }
          const payload = JSON.parse(body.messages[1].content) as { items: { id: string }[] }
          const items = payload.items.map(item => ({ id: item.id, name: '智能体监控', description: '显示智能体聊天和系统占用的侧栏面板。' }))
          return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ items }) } }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
        }
        return new Response(JSON.stringify({ responseData: { translatedText: '示例' }, responseStatus: 200 }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      }) as typeof fetch
    })

    const initial = await worker.settingsGet()
    assert.equal(initial.provider, 'free')
    assert.equal(initial.hasKey, false)
    assert.equal(initial.presets.length, 7)

    const saved = await worker.settingsSet({ provider: 'deepseek', apiKey: 'sk-secret' })
    assert.equal(saved.provider, 'deepseek')
    assert.equal(saved.baseUrl, 'https://api.deepseek.com/v1')
    assert.equal(saved.model, 'deepseek-chat')
    assert.equal(saved.hasKey, true)
    assert.equal(await secrets.get('apiKey:deepseek'), 'sk-secret')

    const boot = await worker.bootstrap()
    assert.equal(boot.provider.id, 'deepseek')
    assert.equal(boot.provider.kind, 'llm')
    assert.equal(boot.recommendedPageSize, 20)

    const tested = await worker.settingsTest({ provider: 'deepseek' })
    assert.equal(tested.ok, true)
    assert.match(tested.sample ?? '', /智能体监控/)

    const customTest = await worker.settingsTest({
      provider: 'custom',
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'qwen2.5:7b'
    })
    assert.equal(customTest.ok, true)

    const cleared = await worker.settingsSet({ provider: 'deepseek', apiKey: null })
    assert.equal(cleared.hasKey, false)
    assert.equal(await secrets.get('apiKey:deepseek'), null)

    await assert.rejects(() => worker.settingsSet({ provider: 'bogus' as never }), /未知的翻译服务/)
  } finally {
    fixture.cleanup()
  }
})

test('translation errors are reported without throwing', async () => {
  const fixture = writeOrcaFixture()
  try {
    const worker = createWorker(fakeOrca(), { dataDirs: [fixture.dir], fetchImpl: failingFetch() })
    await worker.settingsSet({ provider: 'deepseek' })
    const result = await worker.translate({ keys: ['alice.notes'] })
    assert.ok(result.error)
    assert.equal(result.error.code, 'not_configured')
    assert.match(result.error.message, /API Key/)
    assert.equal(result.items.length, 1)
    assert.equal(result.items[0].zhName, null)

    await worker.settingsSet({ provider: 'deepseek', apiKey: 'sk-x' })
    const failed = await worker.translate({ keys: ['alice.notes'] })
    assert.ok(failed.error)
    assert.equal(failed.error.code, 'network')
    assert.match(failed.error.message, /无法连接翻译服务/)
    assert.equal(failed.cacheCount, 0)
  } finally {
    fixture.cleanup()
  }
})

test('install and update drive the Orca CLI, including the approval handshake', async () => {
  const fixture = writeOrcaFixture()
  try {
    const calls: string[][] = []
    const outcomes: CliOutcome[] = [
      {
        code: 3,
        stdout: JSON.stringify({
          ok: false,
          error: {
            code: 'approval_required',
            message: 'Notes Panel runs code in Orca.\nIt asks for: storage:own.',
            data: { approvalFingerprint: 'fp-123' }
          }
        }),
        stderr: ''
      },
      {
        code: 0,
        stdout: JSON.stringify({ ok: true, result: { pluginKey: 'alice.notes', version: '0.3.0', approval: 'approve-flag' } }),
        stderr: ''
      },
      { code: 0, stdout: JSON.stringify({ ok: true, result: { pluginKey: 'alice.notes', version: '0.3.1' } }), stderr: '' }
    ]
    const worker = createWorker(fakeOrca(), {
      dataDirs: [fixture.dir],
      fetchImpl: failingFetch(),
      runOrca: async args => {
        calls.push(args)
        const outcome = outcomes.shift() ?? { code: 1, stdout: '', stderr: 'unexpected call' }
        if (outcome.code === 0 && args[1] === 'install') {
          // Simulate Orca updating the lockfile once the install succeeds.
          writeFileSync(
            join(fixture.dir, 'plugins', 'plugins.lock.json'),
            JSON.stringify({
              version: 1,
              plugins: {
                'alice.notes': { pluginKey: 'alice.notes', version: '0.3.0', source: { kind: 'marketplace' } }
              }
            })
          )
        }
        return outcome
      }
    })

    const first = await worker.install({ key: 'alice.notes', catalogId: 'com1' })
    assert.equal(first.ok, false)
    assert.equal(first.status, 'needs_approval')
    assert.equal(first.approvalFingerprint, 'fp-123')
    assert.match(first.message, /runs code in Orca/)
    assert.deepEqual(calls[0], ['plugin', 'install', 'alice.notes', '--catalog', 'com1', '--json'])

    const second = await worker.install({ key: 'alice.notes', catalogId: 'com1', approve: 'fp-123' })
    assert.equal(second.ok, true)
    assert.equal(second.status, 'installed')
    assert.equal(second.installedVersion, '0.3.0')
    assert.match(second.message, /已安装 alice\.notes v0\.3\.0/)
    assert.deepEqual(calls[1], ['plugin', 'install', 'alice.notes', '--catalog', 'com1', '--json', '--approve', 'fp-123'])

    // After a successful install the catalog store re-read the lockfile.
    const list = await worker.list({ filter: 'installed' })
    assert.equal(list.items.length, 1)
    assert.equal(list.items[0].installedVersion, '0.3.0')
    assert.equal(list.items[0].updateAvailable, false)

    const updated = await worker.install({ key: 'alice.notes', update: true })
    assert.equal(updated.ok, true)
    assert.equal(updated.status, 'updated')
    assert.equal(updated.installedVersion, '0.3.1')
    assert.deepEqual(calls[2], ['plugin', 'update', 'alice.notes', '--json'])
  } finally {
    fixture.cleanup()
  }
})

test('install reports CLI failures, timeouts and missing plugins clearly', async () => {
  const fixture = writeOrcaFixture()
  try {
    const missing = createWorker(fakeOrca(), { dataDirs: [fixture.dir], fetchImpl: failingFetch() })
    const unknown = await missing.install({ key: 'nobody.nothing' })
    assert.equal(unknown.status, 'error')
    assert.match(unknown.message, /目录中找不到/)

    const spawnFailed = createWorker(fakeOrca(), {
      dataDirs: [fixture.dir],
      fetchImpl: failingFetch(),
      runOrca: async () => ({ code: null, stdout: '', stderr: '', spawnError: 'spawn orca ENOENT' })
    })
    const noCli = await spawnFailed.install({ key: 'alice.notes' })
    assert.equal(noCli.status, 'error')
    assert.match(noCli.message, /无法调用 Orca 命令行/)

    const timedOut = createWorker(fakeOrca(), {
      dataDirs: [fixture.dir],
      fetchImpl: failingFetch(),
      runOrca: async () => ({ code: null, stdout: '', stderr: '', timedOut: true })
    })
    const timeout = await timedOut.install({ key: 'alice.notes' })
    assert.equal(timeout.status, 'error')
    assert.match(timeout.message, /超时/)

    const rejected = createWorker(fakeOrca(), {
      dataDirs: [fixture.dir],
      fetchImpl: failingFetch(),
      runOrca: async () => ({
        code: 1,
        stdout: JSON.stringify({ ok: false, error: { code: 'plugin_install_failed', message: 'Repository not found.' } }),
        stderr: ''
      })
    })
    const failure = await rejected.install({ key: 'alice.notes' })
    assert.equal(failure.status, 'error')
    assert.equal(failure.message, 'Repository not found.')
  } finally {
    fixture.cleanup()
  }
})
