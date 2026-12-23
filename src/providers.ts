import type { ProviderId, ProviderPreset } from './types'

/** A translation failure with a stable code the panel and worker can branch on. */
export class TranslateError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'TranslateError'
    this.code = code
  }
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'free',
    label: '免费机翻（MyMemory）',
    kind: 'free',
    baseUrl: '',
    model: '',
    needsKey: false,
    keyOptional: false,
    note: '无需配置，开箱即用。会把插件名称与简介发送到 MyMemory 公共翻译接口；匿名使用每天约 5000 字符，机翻质量一般。'
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    kind: 'llm',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    needsKey: true,
    keyOptional: false,
    note: '中文翻译自然、价格低。在 platform.deepseek.com 创建 API Key 后填入。'
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    kind: 'llm',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    needsKey: true,
    keyOptional: false,
    note: 'glm-4-flash 免费额度充足。在 bigmodel.cn 创建 API Key 后填入。'
  },
  {
    id: 'qwen',
    label: '通义千问（DashScope）',
    kind: 'llm',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-turbo',
    needsKey: true,
    keyOptional: false,
    note: '阿里云百炼 OpenAI 兼容模式。在 bailian.console.aliyun.com 创建 API Key 后填入。'
  },
  {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    kind: 'llm',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-7B-Instruct',
    needsKey: true,
    keyOptional: false,
    note: '汇集多种开源模型。在 cloud.siliconflow.cn 创建 API Key 后填入。'
  },
  {
    id: 'ollama',
    label: '本地 Ollama（离线）',
    kind: 'llm',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5:7b',
    needsKey: false,
    keyOptional: true,
    note: '完全离线：先在本机安装并运行 Ollama，执行 ollama pull qwen2.5:7b（或换成你已下载的模型）。API Key 可留空。'
  },
  {
    id: 'custom',
    label: '自定义 OpenAI 兼容接口',
    kind: 'llm',
    baseUrl: '',
    model: '',
    needsKey: false,
    keyOptional: true,
    note: '填写任意 OpenAI 兼容的 /chat/completions 接口地址、模型名与 API Key（本地服务可不填 Key）。'
  }
]

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === 'string' && PROVIDER_PRESETS.some(preset => preset.id === value)
}

export function findPreset(id: ProviderId): ProviderPreset {
  return PROVIDER_PRESETS.find(preset => preset.id === id) ?? PROVIDER_PRESETS[0]
}

export type ProviderItem = { id: string; name?: string; description?: string }
export type ProviderResult = { name?: string; description?: string }

export type LlmConfig = { baseUrl: string; model: string; apiKey: string }

const SYSTEM_PROMPT = `你是 Orca 编辑器插件市场的专业本地化译者。用户会给出若干插件条目，每个条目有 id、name（插件原名，通常为英文，也可能是其它语言）和 description（简介原文）。请把它们翻译成自然、简洁的简体中文。

要求：
1. name 译成简短的中文插件名（尽量不超过 20 个汉字或 28 个字符），保留专有名词与品牌名；description 译成 1–3 句通顺的简体中文，不添加原文没有的信息，不遗漏要点。
2. 保持原样的内容：产品名、品牌名、技术名词、命令、代码标识符、文件扩展名（如 Orca、GitHub、VS Code、Excalidraw、MCP、CLI、SQLite、JSON、.xlsx、.docx）以及全大写的缩写。
3. 统一术语：agent / agents → 智能体；panel → 面板；sidebar → 侧栏；worktree → 工作树；theme → 主题；syntax highlighting → 语法高亮；language pack → 语言包；keybinding → 快捷键；template → 模板；terminal → 终端；editor → 编辑器；repository → 仓库；pull request → 拉取请求；commit → 提交；session → 会话；workflow → 工作流；extension → 扩展。
4. 如果原文已经是中文，原样返回；如果原文是其它语言（如越南语、日语），也译成简体中文。
5. 只输出一个 JSON 对象，格式为 {"items":[{"id":"<与输入相同>","name":"...","description":"..."}]}。只返回输入里给出的字段（没给 name 就不要返回 name，没给 description 就不要返回 description），顺序与输入一致。不要输出 Markdown 代码块、解释或其它文字。`

function chatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  return /\/chat\/completions$/i.test(trimmed) ? trimmed : `${trimmed}/chat/completions`
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as Error & { cause?: unknown }).cause
    const causeText = cause instanceof Error ? `（${cause.message}）` : ''
    return `${error.message}${causeText}`
  }
  return String(error)
}

type FetchOutcome = { status: number; ok: boolean; text: string }

async function fetchText(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  outerSignal: AbortSignal | undefined
): Promise<FetchOutcome> {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const onOuterAbort = (): void => controller.abort()
  if (outerSignal) {
    if (outerSignal.aborted) {
      controller.abort()
    } else {
      outerSignal.addEventListener('abort', onOuterAbort)
    }
  }
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal })
    const text = await response.text()
    return { status: response.status, ok: response.ok, text }
  } catch (error) {
    if (timedOut) {
      throw new TranslateError('timeout', `请求翻译服务超时（${Math.round(timeoutMs / 1000)} 秒）。请检查网络，或在「设置」里换一个更近的服务。`)
    }
    if (outerSignal && outerSignal.aborted) {
      throw new TranslateError('cancelled', '翻译请求已取消。')
    }
    throw new TranslateError('network', `无法连接翻译服务：${describeError(error)}`)
  } finally {
    clearTimeout(timer)
    if (outerSignal) {
      outerSignal.removeEventListener('abort', onOuterAbort)
    }
  }
}

function snippet(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > 220 ? `${clean.slice(0, 220)}…` : clean
}

function httpError(status: number, body: string): TranslateError {
  if (status === 401 || status === 403) {
    return new TranslateError('auth', `API Key 无效或没有权限（HTTP ${status}）。请在「设置」中检查密钥。`)
  }
  if (status === 404) {
    return new TranslateError('not_found', '接口地址或模型不存在（HTTP 404）。请在「设置」中检查接口地址与模型名。')
  }
  if (status === 429) {
    return new TranslateError('rate_limit', '翻译服务提示请求过于频繁或额度不足（HTTP 429）。请稍后再试。')
  }
  return new TranslateError('http', `翻译服务返回错误（HTTP ${status}）：${snippet(body) || '无详细信息'}`)
}

function extractJson(text: string): unknown {
  let trimmed = text.trim()
  const fence = /^```[a-zA-Z0-9_-]*\s*([\s\S]*?)\s*```$/.exec(trimmed)
  if (fence) {
    trimmed = fence[1].trim()
  }
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1))
      } catch {
        // Fall through to the error below.
      }
    }
  }
  throw new TranslateError('parse', '翻译模型返回的内容不是有效的 JSON。请确认所选模型支持指令跟随，或换一个模型。')
}

function readLlmContent(body: string): string {
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    throw new TranslateError('http', `翻译服务返回了无法解析的响应：${snippet(body)}`)
  }
  const choices = (parsed as { choices?: unknown })?.choices
  const first = Array.isArray(choices) ? (choices[0] as Record<string, unknown> | undefined) : undefined
  const message = first && typeof first === 'object' ? (first['message'] as Record<string, unknown> | undefined) : undefined
  const content = message?.['content']
  if (typeof content === 'string') {
    return content
  }
  if (Array.isArray(content)) {
    const parts = content
      .map(part => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : ''))
      .join('')
    if (parts) {
      return parts
    }
  }
  throw new TranslateError('parse', '翻译服务没有返回可用的文本内容。请检查模型名称是否正确。')
}

function parseLlmItems(content: string): Map<string, ProviderResult> {
  const parsed = extractJson(content)
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
      ? ((parsed as { items: unknown[] }).items)
      : []
  const results = new Map<string, ProviderResult>()
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') {
      continue
    }
    const record = raw as Record<string, unknown>
    const id = typeof record['id'] === 'string' ? record['id'] : typeof record['id'] === 'number' ? String(record['id']) : ''
    if (!id) {
      continue
    }
    const result: ProviderResult = {}
    if (typeof record['name'] === 'string' && record['name'].trim()) {
      result.name = record['name'].trim()
    }
    if (typeof record['description'] === 'string' && record['description'].trim()) {
      result.description = record['description'].trim()
    }
    results.set(id, result)
  }
  return results
}

function batchProviderItems(items: ProviderItem[]): ProviderItem[][] {
  const batches: ProviderItem[][] = []
  let current: ProviderItem[] = []
  let chars = 0
  const MAX_ITEMS = 14
  const MAX_CHARS = 6000
  for (const item of items) {
    const size = (item.name?.length ?? 0) + (item.description?.length ?? 0)
    if (current.length > 0 && (current.length >= MAX_ITEMS || chars + size > MAX_CHARS)) {
      batches.push(current)
      current = []
      chars = 0
    }
    current.push(item)
    chars += size
  }
  if (current.length > 0) {
    batches.push(current)
  }
  return batches
}

async function chatBatch(
  batch: ProviderItem[],
  config: LlmConfig,
  fetchImpl: typeof fetch,
  signal: AbortSignal | undefined
): Promise<Map<string, ProviderResult>> {
  const url = chatCompletionsUrl(config.baseUrl)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json'
  }
  if (config.apiKey) {
    headers['Authorization'] = `Bearer ${config.apiKey}`
  }
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify({ items: batch }) }
  ]
  const baseBody: Record<string, unknown> = {
    model: config.model,
    stream: false,
    messages
  }
  let outcome = await fetchText(
    fetchImpl,
    url,
    { method: 'POST', headers, body: JSON.stringify({ ...baseBody, response_format: { type: 'json_object' } }) },
    45000,
    signal
  )
  // Some OpenAI-compatible servers reject response_format; retry once without it.
  if ((outcome.status === 400 || outcome.status === 422) && /response_format|json_object|json mode/i.test(outcome.text)) {
    outcome = await fetchText(fetchImpl, url, { method: 'POST', headers, body: JSON.stringify(baseBody) }, 45000, signal)
  }
  if (!outcome.ok) {
    throw httpError(outcome.status, outcome.text)
  }
  const content = readLlmContent(outcome.text)
  return parseLlmItems(content)
}

/** Translates only the fields present on each item; `id` maps results back to items. */
export async function translateWithLlm(
  items: ProviderItem[],
  config: LlmConfig,
  fetchImpl: typeof fetch,
  signal?: AbortSignal
): Promise<Map<string, ProviderResult>> {
  if (!config.baseUrl.trim()) {
    throw new TranslateError('not_configured', '尚未填写翻译服务地址。请打开「设置」填写接口地址与模型名。')
  }
  if (!config.model.trim()) {
    throw new TranslateError('not_configured', '尚未填写模型名称。请打开「设置」填写模型名。')
  }
  const results = new Map<string, ProviderResult>()
  for (const batch of batchProviderItems(items)) {
    const part = await chatBatch(batch, config, fetchImpl, signal)
    for (const [id, value] of part) {
      results.set(id, value)
    }
  }
  return results
}

// ---------------------------------------------------------------------------
// MyMemory free machine translation
// ---------------------------------------------------------------------------

const MYMEMORY_ENDPOINT = 'https://api.mymemory.translated.net/get'
const MYMEMORY_MAX_BYTES = 460
const ORCA_TOKEN = 'XXORCAXX'

const encoder = new TextEncoder()
const byteLength = (text: string): number => encoder.encode(text).length

function splitForMyMemory(text: string): string[] {
  if (byteLength(text) <= MYMEMORY_MAX_BYTES) {
    return [text]
  }
  const pieces: string[] = []
  const sentences = text.split(/(?<=[.!?;:])\s+/)
  for (const sentence of sentences) {
    if (byteLength(sentence) <= MYMEMORY_MAX_BYTES) {
      pieces.push(sentence)
      continue
    }
    let current = ''
    for (const word of sentence.split(/\s+/)) {
      const candidate = current ? `${current} ${word}` : word
      if (current && byteLength(candidate) > MYMEMORY_MAX_BYTES) {
        pieces.push(current)
        current = word
      } else {
        current = candidate
      }
    }
    if (current) {
      pieces.push(current)
    }
  }
  const chunks: string[] = []
  let current = ''
  for (const piece of pieces) {
    const candidate = current ? `${current} ${piece}` : piece
    if (current && byteLength(candidate) > MYMEMORY_MAX_BYTES) {
      chunks.push(current)
      current = piece
    } else {
      current = candidate
    }
  }
  if (current) {
    chunks.push(current)
  }
  return chunks
}

function decodeEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&#x27;|&apos;/gi, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
}

function protectBrand(text: string): string {
  return text.replace(/\bOrca\b/g, ORCA_TOKEN)
}

function restoreBrand(text: string): string {
  return text.replace(/XXORCAXX/gi, 'Orca')
}

/** MyMemory renders "agent" as 客服代表/代理 in some contexts; Orca always means an AI agent. */
function fixDomainTerms(source: string, translated: string): string {
  let result = restoreBrand(translated)
  if (/\bagents?\b/i.test(source)) {
    result = result.replace(/客服代表|座席|代理商|代理程序|代理/g, '智能体')
  }
  return result
}

async function myMemoryChunk(
  chunk: string,
  sourceLang: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal | undefined
): Promise<string> {
  const url = `${MYMEMORY_ENDPOINT}?q=${encodeURIComponent(chunk)}&langpair=${encodeURIComponent(`${sourceLang}|zh-CN`)}`
  const outcome = await fetchText(
    fetchImpl,
    url,
    { method: 'GET', headers: { Accept: 'application/json' } },
    15000,
    signal
  )
  let parsed: Record<string, unknown> | null = null
  try {
    parsed = JSON.parse(outcome.text) as Record<string, unknown>
  } catch {
    parsed = null
  }
  const data = parsed && typeof parsed['responseData'] === 'object' ? (parsed['responseData'] as Record<string, unknown>) : null
  const translated = data && typeof data['translatedText'] === 'string' ? data['translatedText'] : ''
  const status = parsed ? String(parsed['responseStatus'] ?? '') : ''
  const quotaFinished = Boolean(parsed?.['quotaFinished'])
  const quotaWarning = /MYMEMORY WARNING|USED ALL AVAILABLE FREE TRANSLATIONS|YOU HAVE USED/i.test(translated)
  if (outcome.status === 429 || quotaFinished || quotaWarning || status === '429') {
    throw new TranslateError(
      'quota',
      '免费机翻今天的额度已用完（MyMemory 匿名额度约 5000 字符/天）。请打开「设置」改用大模型翻译，或明天再试。'
    )
  }
  if (!outcome.ok) {
    throw httpError(outcome.status, outcome.text)
  }
  if (!parsed || !translated) {
    throw new TranslateError('parse', '免费机翻返回了无法解析的结果，请稍后重试或在「设置」中改用大模型翻译。')
  }
  if (status && status !== '200') {
    throw new TranslateError('http', `免费机翻返回错误（${status}）：${snippet(translated)}`)
  }
  return translated
}

/** Guesses the source language for MyMemory; only scripts that are unambiguous. */
export function detectSourceLanguage(text: string): string {
  if (/[぀-ヿ]/.test(text)) {
    return 'ja'
  }
  if (/[가-힯]/.test(text)) {
    return 'ko'
  }
  if (/[Ѐ-ӿ]/.test(text)) {
    return 'ru'
  }
  if (/[ăâđêôơư]|[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(text)) {
    return 'vi'
  }
  return 'en'
}

export async function translateWithMyMemoryText(
  text: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal
): Promise<string> {
  const source = text.trim()
  if (!source) {
    return ''
  }
  const protectedText = protectBrand(source)
  const sourceLang = detectSourceLanguage(source)
  const chunks = splitForMyMemory(protectedText)
  const parts: string[] = []
  for (const chunk of chunks) {
    parts.push(await myMemoryChunk(chunk, sourceLang, fetchImpl, signal))
  }
  const joined = parts.join(' ').replace(/XXORCAXX\s*(?=[一-鿿])/gi, 'Orca ')
  const fixed = sourceLang === 'en' ? fixDomainTerms(source, decodeEntities(joined)) : restoreBrand(decodeEntities(joined))
  return fixed.replace(/\s+/g, ' ').trim()
}

/** Translates fields in small concurrent requests; stops early on quota or cancellation. */
export async function translateWithMyMemory(
  items: ProviderItem[],
  fetchImpl: typeof fetch,
  signal?: AbortSignal
): Promise<Map<string, ProviderResult>> {
  type Task = { id: string; field: 'name' | 'description'; text: string }
  const tasks: Task[] = []
  for (const item of items) {
    if (item.name) {
      tasks.push({ id: item.id, field: 'name', text: item.name })
    }
    if (item.description) {
      tasks.push({ id: item.id, field: 'description', text: item.description })
    }
  }
  const settled: Array<PromiseSettledResult<string> | undefined> = new Array(tasks.length)
  let next = 0
  let stopped = false
  const run = async (): Promise<void> => {
    while (!stopped && next < tasks.length) {
      const index = next
      next += 1
      try {
        if (signal?.aborted) {
          throw new TranslateError('cancelled', '翻译请求已取消。')
        }
        settled[index] = { status: 'fulfilled', value: await translateWithMyMemoryText(tasks[index].text, fetchImpl, signal) }
      } catch (reason) {
        settled[index] = { status: 'rejected', reason }
        const code = reason instanceof TranslateError ? reason.code : ''
        if (code === 'quota' || code === 'cancelled') {
          stopped = true
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, tasks.length) }, () => run()))
  const results = new Map<string, ProviderResult>()
  let firstError: unknown = null
  tasks.forEach((task, index) => {
    const outcome = settled[index]
    if (outcome && outcome.status === 'fulfilled') {
      if (outcome.value) {
        const current = results.get(task.id) ?? {}
        current[task.field] = outcome.value
        results.set(task.id, current)
      }
    } else if (firstError === null && outcome && outcome.status === 'rejected') {
      firstError = outcome.reason
    }
  })
  if (firstError !== null) {
    // Partial successes (cached by the caller) are still useful, so attach them to the error.
    const error = firstError instanceof TranslateError ? firstError : new TranslateError('network', describeError(firstError))
    ;(error as TranslateError & { partial?: Map<string, ProviderResult> }).partial = results
    throw error
  }
  return results
}
