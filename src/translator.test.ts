import { assert, test } from 'orca/testing'
import { TranslateError, detectSourceLanguage } from './providers'
import { TranslationEngine, looksChinese } from './translator'
import { fakeSecrets, fakeStorage } from './fixtures'

type MockResponse = { status?: number; body: unknown }

function mockFetch(handler: (url: string, init: RequestInit | undefined) => MockResponse | Promise<MockResponse>): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const result = await handler(url, init)
    const text = typeof result.body === 'string' ? result.body : JSON.stringify(result.body)
    return new Response(text, { status: result.status ?? 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
}

function failingFetch(): typeof fetch {
  return (async () => {
    throw new Error('network should not be called')
  }) as typeof fetch
}

function llmAnswer(items: Array<{ id: string; name?: string; description?: string }>): MockResponse {
  return { body: { choices: [{ message: { content: JSON.stringify({ items }) } }] } }
}

test('detectSourceLanguage only marks unambiguous scripts', () => {
  assert.equal(detectSourceLanguage('A sidebar panel for quick notes.'), 'en')
  assert.equal(detectSourceLanguage('Dùng Orca bằng tiếng Việt cho công việc.'), 'vi')
  assert.equal(detectSourceLanguage('エージェントのチャットを表示します。'), 'ja')
  assert.equal(detectSourceLanguage('에이전트 채팅을 표시합니다.'), 'ko')
  assert.equal(detectSourceLanguage('Панель для заметок.'), 'ru')
})

test('non-English sources use their detected language for free translation', async () => {
  const pairs: string[] = []
  const engine = new TranslationEngine({
    storage: fakeStorage(),
    secrets: fakeSecrets(),
    fetchImpl: mockFetch(url => {
      pairs.push(new URL(url).searchParams.get('langpair') ?? '')
      return { body: { responseData: { translatedText: '中文译文' }, responseStatus: 200 } }
    })
  })
  const result = await engine.translate(
    [{ key: 'vi.one', name: 'Tiếng Việt cho Orca', description: 'Dùng Orca bằng tiếng Việt cho công việc.' }],
    false
  )
  assert.equal(result.error, null)
  assert.equal(result.items[0].zhName, '中文译文')
  assert.deepEqual(pairs, ['vi|zh-CN', 'vi|zh-CN'])
})

test('looksChinese separates Chinese text from English text', () => {
  assert.equal(looksChinese('完整的中文界面语言包，覆盖全部设置页面。'), true)
  assert.equal(looksChinese('简体中文'), true)
  assert.equal(looksChinese('A sidebar panel for quick notes.'), false)
  assert.equal(looksChinese('Notes 中文'), false)
  assert.equal(looksChinese(''), false)
})

test('curated and native Chinese entries need no provider call', async () => {
  let calls = 0
  const engine = new TranslationEngine({
    storage: fakeStorage(),
    secrets: fakeSecrets(),
    fetchImpl: mockFetch(() => {
      calls += 1
      return { body: {} }
    })
  })
  const result = await engine.attach([
    { key: 'stablyai.orca-excalidraw', name: 'Excalidraw', description: 'Draw diagrams' },
    { key: 'someone.zh', name: '中文名称', description: '这是一个中文简介，不需要翻译。' }
  ])
  const curated = result.get('stablyai.orca-excalidraw')
  assert.ok(curated)
  assert.equal(curated.zhName, 'Excalidraw 手绘图')
  assert.equal(curated.trSource, 'curated')
  const native = result.get('someone.zh')
  assert.ok(native)
  assert.equal(native.zhName, '中文名称')
  assert.equal(native.zhDesc, '这是一个中文简介，不需要翻译。')
  assert.equal(native.trSource, 'native')
  assert.equal(calls, 0)
})

test('free provider translates with MyMemory, restores Orca and fixes agent terms, then caches', async () => {
  const storage = fakeStorage()
  const requested: string[] = []
  const engine = new TranslationEngine({
    storage,
    secrets: fakeSecrets(),
    fetchImpl: mockFetch(url => {
      requested.push(decodeURIComponent(url))
      const text = decodeURIComponent(new URL(url).searchParams.get('q') ?? '')
      if (text.includes('Agent Note')) {
        return { body: { responseData: { translatedText: 'XXORCAXX 客服代表的笔记' }, responseStatus: 200 } }
      }
      return { body: { responseData: { translatedText: '显示 XXORCAXX 的每个客服代表聊天。' }, responseStatus: 200 } }
    })
  })
  const result = await engine.translate(
    [{ key: 'u.one', name: 'Orca Agent Note', description: 'Show every agent chat for Orca.' }],
    false
  )
  assert.equal(result.error, null)
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].zhName, 'Orca 智能体的笔记')
  assert.equal(result.items[0].zhDesc, '显示 Orca 的每个智能体聊天。')
  assert.equal(result.items[0].trSource, 'provider')
  assert.equal(result.cacheCount, 2)
  assert.equal(requested.length, 2)
  assert.match(requested[0], /langpair=en\|zh-CN/)
  assert.match(requested[0], /XXORCAXX Agent Note/)
  assert.equal(result.provider.id, 'free')

  // A fresh engine reads the cached translations from storage without calling the network.
  const cachedOnly = new TranslationEngine({ storage, secrets: fakeSecrets(), fetchImpl: failingFetch() })
  const attached = await cachedOnly.attach([{ key: 'u.one', name: 'Orca Agent Note', description: 'Show every agent chat for Orca.' }])
  const item = attached.get('u.one')
  assert.ok(item)
  assert.equal(item.zhName, 'Orca 智能体的笔记')
  assert.equal(item.zhDesc, '显示 Orca 的每个智能体聊天。')
  assert.equal(item.trSource, 'provider')
})

test('MyMemory quota responses become a quota error without retrying forever', async () => {
  let calls = 0
  const engine = new TranslationEngine({
    storage: fakeStorage(),
    secrets: fakeSecrets(),
    fetchImpl: mockFetch(() => {
      calls += 1
      return { body: { responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.' }, responseStatus: 200, quotaFinished: true } }
    })
  })
  const result = await engine.translate([{ key: 'a.b', name: 'Alpha Tool', description: 'Does alpha things.' }], false)
  assert.ok(result.error)
  assert.equal(result.error.code, 'quota')
  assert.match(result.error.message, /额度已用完/)
  assert.equal(calls <= 2, true)
  assert.equal(result.cacheCount, 0)
})

test('LLM provider translates in a batch, sends the key and caches per field', async () => {
  const storage = fakeStorage()
  const secrets = fakeSecrets()
  const engine = new TranslationEngine({
    storage,
    secrets,
    now: () => 1234,
    fetchImpl: mockFetch((url, init) => {
      assert.equal(url, 'https://api.deepseek.com/v1/chat/completions')
      assert.equal(init?.method, 'POST')
      const headers = init?.headers as Record<string, string>
      assert.equal(headers['Authorization'], 'Bearer sk-test')
      const body = JSON.parse(String(init?.body)) as { model: string; messages: { role: string; content: string }[] }
      assert.equal(body.model, 'deepseek-chat')
      const payload = JSON.parse(body.messages[1].content) as { items: Array<{ id: string; name?: string; description?: string }> }
      assert.equal(payload.items.length, 2)
      assert.deepEqual(payload.items[0], {
        id: 'u.notes',
        name: 'Notes Panel',
        description: 'A sidebar panel for quick notes.'
      })
      return llmAnswer([
        { id: 'u.notes', name: '笔记面板', description: '用于快速记笔记的侧栏面板。' },
        { id: 'u.syntax', name: 'Carol 语法高亮', description: '为 Carol 文件提供语法高亮。' }
      ])
    })
  })
  const saved = await engine.saveSettings({ provider: 'deepseek', apiKey: ' sk-test ' })
  assert.equal(saved.provider, 'deepseek')
  assert.equal(saved.baseUrl, 'https://api.deepseek.com/v1')
  assert.equal(saved.model, 'deepseek-chat')
  assert.equal(saved.hasKey, true)

  const result = await engine.translate(
    [
      { key: 'u.notes', name: 'Notes Panel', description: 'A sidebar panel for quick notes.' },
      { key: 'u.syntax', name: 'Carol Syntax', description: 'Syntax highlighting for Carol files.' }
    ],
    false
  )
  assert.equal(result.error, null)
  assert.deepEqual(
    result.items.map(item => [item.key, item.zhName, item.zhDesc, item.trSource]),
    [
      ['u.notes', '笔记面板', '用于快速记笔记的侧栏面板。', 'provider'],
      ['u.syntax', 'Carol 语法高亮', '为 Carol 文件提供语法高亮。', 'provider']
    ]
  )
  assert.equal(result.cacheCount, 4)

  // Cached translations are reused by a new engine without any network call.
  const cached = new TranslationEngine({ storage, secrets, fetchImpl: failingFetch() })
  const attached = await cached.attach([{ key: 'u.notes', name: 'Notes Panel', description: 'A sidebar panel for quick notes.' }])
  assert.equal(attached.get('u.notes')?.zhName, '笔记面板')
  assert.equal(attached.get('u.notes')?.trSource, 'provider')

  // The stored API key was trimmed and lives outside the settings record.
  assert.equal(await secrets.get('apiKey:deepseek'), 'sk-test')
  assert.equal(JSON.stringify(await storage.get('settings')).includes('sk-test'), false)
})

test('LLM request without response_format support retries without it', async () => {
  const bodies: Record<string, unknown>[] = []
  const engine = new TranslationEngine({
    storage: fakeStorage(),
    secrets: fakeSecrets({ 'apiKey:custom': 'k' }),
    fetchImpl: mockFetch((_url, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      bodies.push(body)
      if ('response_format' in body) {
        return { status: 400, body: { error: { message: 'response_format is not supported by this model' } } }
      }
      return llmAnswer([{ id: 'x.y', name: '小工具', description: '一个好用小工具。' }])
    })
  })
  await engine.saveSettings({ provider: 'custom', baseUrl: 'http://localhost:8080/v1', model: 'local-model', apiKey: 'k' })
  const result = await engine.translate([{ key: 'x.y', name: 'Tiny Tool', description: 'A handy little tool.' }], false)
  assert.equal(result.error, null)
  assert.equal(result.items[0].zhName, '小工具')
  assert.equal(bodies.length, 2)
  assert.equal('response_format' in bodies[0], true)
  assert.equal('response_format' in bodies[1], false)
})

test('LLM failures report a clear code and cache nothing', async () => {
  const storage = fakeStorage()
  const secrets = fakeSecrets({ 'apiKey:deepseek': 'bad-key' })
  const engine = new TranslationEngine({
    storage,
    secrets,
    fetchImpl: mockFetch(() => ({ status: 401, body: { error: { message: 'invalid api key' } } }))
  })
  await engine.saveSettings({ provider: 'deepseek' })
  const result = await engine.translate([{ key: 'a.b', name: 'Alpha', description: 'Alpha description.' }], false)
  assert.ok(result.error)
  assert.equal(result.error.code, 'auth')
  assert.match(result.error.message, /API Key 无效/)
  assert.equal(result.cacheCount, 0)
})

test('a free translation is upgraded once an LLM provider is configured', async () => {
  const storage = fakeStorage()
  const secrets = fakeSecrets()
  const freeEngine = new TranslationEngine({
    storage,
    secrets,
    fetchImpl: mockFetch(() => ({ body: { responseData: { translatedText: '旧机翻' }, responseStatus: 200 } }))
  })
  const first = await freeEngine.translate([{ key: 'a.b', name: 'Alpha', description: 'Alpha description.' }], false)
  assert.equal(first.items[0].zhName, '旧机翻')

  // Before an API key exists, the free translation stays visible.
  const noKeyEngine = new TranslationEngine({ storage, secrets, fetchImpl: failingFetch() })
  await noKeyEngine.saveSettings({ provider: 'deepseek' })
  const stillFree = await noKeyEngine.attach([{ key: 'a.b', name: 'Alpha', description: 'Alpha description.' }])
  assert.equal(stillFree.get('a.b')?.zhName, '旧机翻')

  // With a key, the free text is hidden until the LLM replaces it.
  await secrets.set('apiKey:deepseek', 'sk-ok')
  const llmEngine = new TranslationEngine({
    storage,
    secrets,
    fetchImpl: mockFetch(() => llmAnswer([{ id: 'a.b', name: '阿尔法', description: '阿尔法简介。' }]))
  })
  const beforeUpgrade = await llmEngine.attach([{ key: 'a.b', name: 'Alpha', description: 'Alpha description.' }])
  assert.equal(beforeUpgrade.get('a.b')?.zhName, null)
  const upgraded = await llmEngine.translate([{ key: 'a.b', name: 'Alpha', description: 'Alpha description.' }], false)
  assert.equal(upgraded.error, null)
  assert.equal(upgraded.items[0].zhName, '阿尔法')
  assert.equal(upgraded.items[0].zhDesc, '阿尔法简介。')
  const keys = (await storage.keys()).filter(key => key.startsWith('tr:'))
  for (const key of keys) {
    const raw = (await storage.get(key)) as { s: string; t: string }
    assert.equal(raw.s, 'llm')
  }
})

test('settings validation and testSettings', async () => {
  const engine = new TranslationEngine({
    storage: fakeStorage(),
    secrets: fakeSecrets(),
    fetchImpl: mockFetch(_url => llmAnswer([{ id: 'sample', name: '智能体监控', description: '展示智能体会话与系统占用的侧栏面板。' }]))
  })
  await assert.rejects(
    () => engine.saveSettings({ provider: 'nope' as never }),
    (error: unknown) => error instanceof TranslateError && error.code === 'invalid_params'
  )
  await assert.rejects(
    () => engine.saveSettings({ provider: 'custom', baseUrl: 'ftp://example.com', model: 'm' }),
    (error: unknown) => error instanceof TranslateError && /http/.test(error.message)
  )
  await assert.rejects(
    () => engine.saveSettings({ provider: 'custom', baseUrl: 'https://example.com/v1', model: '' }),
    (error: unknown) => error instanceof TranslateError && /模型/.test(error.message)
  )

  const notConfigured = await engine.testSettings({ provider: 'deepseek' })
  assert.equal(notConfigured.ok, false)
  assert.match(notConfigured.error ?? '', /API Key/)

  const tested = await engine.testSettings({
    provider: 'custom',
    baseUrl: 'http://localhost:9000/v1',
    model: 'demo',
    apiKey: 'k'
  })
  assert.equal(tested.ok, true)
  assert.match(tested.sample ?? '', /智能体监控/)

  // Testing an unsaved configuration does not persist it.
  const stored = await engine.settingsPayload()
  assert.equal(stored.provider, 'free')
  assert.equal(stored.hasKey, false)
})

test('clearing the cache removes only translation entries', async () => {
  const storage = fakeStorage({ settings: { provider: 'free', baseUrl: '', model: '' }, other: 'keep' })
  const engine = new TranslationEngine({
    storage,
    secrets: fakeSecrets(),
    fetchImpl: mockFetch(() => ({ body: { responseData: { translatedText: '译文' }, responseStatus: 200 } }))
  })
  await engine.translate([{ key: 'a.b', name: 'Alpha', description: 'Alpha description.' }], false)
  assert.equal(await engine.cacheCount(), 2)
  assert.equal(await engine.clearCache(), true)
  assert.equal(await engine.cacheCount(), 0)
  assert.deepEqual(await storage.keys(), ['settings', 'other'])
  assert.equal(await engine.clearCache(), false)
})
