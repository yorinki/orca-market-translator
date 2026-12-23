/**
 * Category grouping shared by the worker and the panel. Mirrors how Orca's built-in
 * marketplace folds raw catalog categories (syntax, panels, language-packs, ...) into a
 * handful of filter groups, and gives each group the same Chinese label Orca uses in zh.
 */

export const CATEGORY_ORDER = [
  'commands',
  'integrations',
  'themes',
  'languages',
  'translations',
  'icons',
  'editors',
  'machines',
  'games',
  'agents'
] as const

export const CATEGORY_LABELS: Record<string, string> = {
  commands: '命令和面板',
  integrations: '集成',
  themes: '主题',
  languages: '语言',
  translations: '翻译',
  icons: '图标',
  editors: '编辑器',
  machines: '远程/虚拟机',
  games: '游戏',
  agents: '智能体',
  official: '官方'
}

const RAW_CATEGORY_GROUPS: Record<string, string> = {
  themes: 'themes',
  'app-themes': 'themes',
  'terminal-themes': 'themes',
  icons: 'icons',
  'icon-themes': 'icons',
  languages: 'languages',
  syntax: 'languages',
  syntaxes: 'languages',
  'language-packs': 'translations',
  localization: 'translations',
  i18n: 'translations',
  translations: 'translations',
  editors: 'editors',
  'file-viewers': 'editors',
  keybindings: 'commands',
  commands: 'commands',
  panels: 'commands',
  'vm-recipes': 'machines',
  machines: 'machines',
  recipes: 'machines',
  games: 'games',
  integrations: 'integrations',
  agents: 'agents'
}

/** Release fields that imply a group for listings without any category. */
const CONTRIBUTE_KIND_GROUPS: Record<string, string> = {
  themes: 'themes',
  terminalThemes: 'themes',
  iconThemes: 'icons',
  syntaxes: 'languages',
  languagePacks: 'translations',
  customEditors: 'editors',
  editors: 'editors',
  vmRecipes: 'machines',
  panels: 'commands',
  commands: 'commands',
  statusBarItems: 'commands',
  hooks: 'commands',
  mcpServers: 'integrations'
}

export function categoryLabel(key: string): string {
  return CATEGORY_LABELS[key] ?? key
}

export function groupOfRawCategory(raw: string): string | null {
  if (raw === 'official') {
    return null
  }
  return RAW_CATEGORY_GROUPS[raw] ?? raw
}

/**
 * Effective filter groups of a listing: raw categories first (minus `official`), and when
 * a listing declares none, the groups implied by what its latest release contributes.
 */
export function effectiveGroups(categories: readonly string[], contributes?: readonly { kind?: string }[]): string[] {
  const groups = new Set<string>()
  for (const raw of categories) {
    const group = groupOfRawCategory(raw)
    if (group) {
      groups.add(group)
    }
  }
  if (groups.size === 0 && contributes) {
    for (const item of contributes) {
      if (item.kind && CONTRIBUTE_KIND_GROUPS[item.kind]) {
        groups.add(CONTRIBUTE_KIND_GROUPS[item.kind])
      }
    }
  }
  const order = (key: string): number => {
    const index = (CATEGORY_ORDER as readonly string[]).indexOf(key)
    return index === -1 ? CATEGORY_ORDER.length : index
  }
  return [...groups].sort((a, b) => order(a) - order(b) || a.localeCompare(b))
}

/** Every extra group some listing declares, in display order, after the well-known ones. */
export function sortGroupKeys(keys: Iterable<string>): string[] {
  const order = (key: string): number => {
    const index = (CATEGORY_ORDER as readonly string[]).indexOf(key)
    return index === -1 ? CATEGORY_ORDER.length : index
  }
  return [...new Set(keys)].sort((a, b) => order(a) - order(b) || a.localeCompare(b))
}
