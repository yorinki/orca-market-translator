import type {
  BootstrapPayload,
  DetailPayload,
  HomePayload,
  InstallInput,
  InstallResult,
  ListingItem,
  ListingQuery,
  ListingResult,
  ProviderSettings,
  ProviderSettingsInput,
  SettingsTestResult,
  TranslateInput,
  TranslateResult
} from './types'

export {}

declare module 'orca' {
  interface PluginRequests {
    /** Catalog summary, category counts and the active translation provider. */
    'market.bootstrap': { input: { refresh?: boolean } | undefined; output: BootstrapPayload }
    /** One request for the first screen: summary plus the first page of listings. */
    'market.home': { input: { refresh?: boolean } | undefined; output: HomePayload }
    /** One page of the marketplace, filtered, sorted and enriched with cached translations. */
    'market.list': { input: ListingQuery; output: ListingResult }
    /** Everything the detail view shows for one listing. */
    'market.detail': { input: { key: string }; output: DetailPayload | null }
    /** Translates the missing names/descriptions of the given listings and caches them. */
    'market.translate': { input: TranslateInput; output: TranslateResult }
    /** Current provider settings; the API key itself never leaves the worker. */
    'market.settings.get': { output: ProviderSettings }
    /** Saves the provider, endpoint, model and (optionally) the API key. */
    'market.settings.set': { input: ProviderSettingsInput; output: ProviderSettings }
    /** Translates a sample sentence with the given (possibly unsaved) configuration. */
    'market.settings.test': { input: ProviderSettingsInput | undefined; output: SettingsTestResult }
    /** Installs or updates a listing through the Orca CLI, handling its approval handshake. */
    'market.install': { input: InstallInput; output: InstallResult }
    /** Deletes every cached machine translation. */
    'market.cache.clear': { output: { cleared: boolean } }
  }
  interface PluginPanelEvents {}
}
