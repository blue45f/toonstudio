import {
  normalizeStudioBg3dEnginePreference,
  type StudioBg3dEnginePreference,
} from "./bg3d/studio-bg3d-engine-selection";
import {
  normalizeStudioCharmBarState,
  type StudioCharmBarState,
} from "./charm/studio-charm-model";
import type { StudioAdvancedFillSettings } from "./fill/advanced-fill-settings";
import { normalizeStudioAdvancedFillSettings } from "./fill/advanced-fill-setting-store";
import {
  normalizeStudioAppSettings,
  type StudioAppSettings,
} from "./studio-app-settings";
import {
  normalizeStudioAssetFavoriteState,
  studioAssetFavoriteStorageKey,
  type StudioAssetFavoriteState,
} from "./assets/asset-favorites";
import {
  normalizeStudioBackgroundRecentState,
  type StudioBackgroundRecentState,
} from "./workspace/background-recent";
import { normalizeRecentColors } from "./color/color-utils";
import {
  normalizeStudioEffectFavoriteState,
  type StudioEffectFavoriteState,
} from "./workspace/effect-favorites";
import {
  normalizeStudioElementsRecentState,
  type StudioElementsRecentState,
} from "./workspace/elements-recent";
import {
  normalizeStudioRememberedPrimaryTool,
  type StudioRememberedPrimaryTool,
} from "./workspace/initial-primary-tool";
import {
  normalizeStudioViewportPanelMemoryState,
  type StudioViewportPanelMemoryState,
} from "./studio-cuttoon-editor/runtime/studio-viewport-panel-layout";

import { partitionSerialStudioFontsByFavorite } from "./lettering/bubble-preset-editor-engine";

import type { StudioAsyncKeyValueStore } from "./workspace/local-database";
import type { StudioServerAiProviderPreference } from "./workspace/server-ai-client";

async function acquireStudioUiPreferencesDatabase() {
  const { acquireStudioLocalDatabase } = await import("./workspace/local-database-runtime");
  return acquireStudioLocalDatabase();
}


export const STUDIO_UI_PREFERENCES_SQLITE_NAMESPACE = "studio-ui-preferences-v1";
export const STUDIO_PAGE_PREVIEW_SIZE_VALUES = [
  "compact",
  "comfortable",
  "large",
] as const;
export type StudioPagePreviewSize = (typeof STUDIO_PAGE_PREVIEW_SIZE_VALUES)[number];

const BACKGROUND_RECENT_KEY = "background-recent";
const BG3D_ENGINE_PREFERENCE_KEY = "bg3d-engine-preference";
const CHARM_BAR_KEY = "charm-bar";
const APP_SETTINGS_KEY = "app-settings";
const ADVANCED_FILL_SETTINGS_KEY = "advanced-fill-settings";
const EFFECT_FAVORITES_KEY = "effect-favorites";
const ELEMENTS_RECENT_KEY = "elements-recent";
const PAGE_PREVIEW_SIZE_KEY = "page-preview-size";
const PRIMARY_TOOL_KEY = "primary-tool";
const RECENT_COLORS_KEY = "recent-colors";
const SERVER_AI_PROVIDER_KEY = "server-ai-provider";
const VIEWPORT_PANEL_MEMORY_KEY = "viewport-panel-memory";

export const STUDIO_UI_BOOLEAN_PREFERENCE_KEYS = [
  "ai-notice-acknowledged",
  "quick-start-dismissed",
  "mobile-hint-dismissed",
  "comment-pins-hidden",
] as const;
export type StudioUiBooleanPreferenceKey =
  (typeof STUDIO_UI_BOOLEAN_PREFERENCE_KEYS)[number];

export interface StudioUiPreferencesRepository {
  readonly authority: "sqlite-opfs";
  loadAppSettings(): Promise<StudioAppSettings>;
  saveAppSettings(settings: StudioAppSettings): Promise<void>;
  loadAdvancedFillSettings(): Promise<StudioAdvancedFillSettings>;
  saveAdvancedFillSettings(settings: StudioAdvancedFillSettings): Promise<void>;
  loadAssetFavorites(userId: string | null): Promise<StudioAssetFavoriteState>;
  saveAssetFavorites(userId: string | null, state: StudioAssetFavoriteState): Promise<void>;
  loadBooleanPreference(key: StudioUiBooleanPreferenceKey): Promise<boolean>;
  saveBooleanPreference(key: StudioUiBooleanPreferenceKey, value: boolean): Promise<void>;
  loadBackgroundRecent(): Promise<StudioBackgroundRecentState>;
  saveBackgroundRecent(state: StudioBackgroundRecentState): Promise<void>;
  /** Which 3D engine the artist explicitly chose for the background editor: WebGPU or WebGL2.
   *  There is no auto lane — a stored legacy "auto" normalizes to WebGPU (ADR 0018). */
  loadBg3dEnginePreference(): Promise<StudioBg3dEnginePreference>;
  saveBg3dEnginePreference(preference: StudioBg3dEnginePreference): Promise<void>;
  /** 참(Charm) 바에 고정한 소재 참조와 순서·펼침 상태. 소재 자체는 저장하지 않는다. */
  loadCharmBar(): Promise<StudioCharmBarState>;
  saveCharmBar(state: StudioCharmBarState): Promise<void>;
  loadFavoriteFonts(userId: string | null): Promise<readonly string[]>;
  saveFavoriteFonts(userId: string | null, fonts: readonly string[]): Promise<void>;
  loadEffectFavorites(): Promise<StudioEffectFavoriteState>;
  saveEffectFavorites(state: StudioEffectFavoriteState): Promise<void>;
  loadElementsRecent(): Promise<StudioElementsRecentState>;
  saveElementsRecent(state: StudioElementsRecentState): Promise<void>;
  loadPagePreviewSize(): Promise<StudioPagePreviewSize>;
  savePagePreviewSize(value: StudioPagePreviewSize): Promise<void>;
  /**
   * 마지막으로 쓴 기본 캔버스 도구(선택/그리기). 없으면 `null` — 빈 문서를 그리기로 여는
   * 기본값과 "기억된 선택"을 구분해야 하므로 불리언 환경설정과 달리 3상태다.
   */
  loadPrimaryTool(): Promise<StudioRememberedPrimaryTool | null>;
  savePrimaryTool(tool: StudioRememberedPrimaryTool): Promise<void>;
  loadRecentColors(ownerScope?: string): Promise<string[]>;
  saveRecentColors(colors: readonly string[], ownerScope?: string): Promise<void>;
  loadServerAiProvider(): Promise<StudioServerAiProviderPreference>;
  saveServerAiProvider(provider: StudioServerAiProviderPreference): Promise<void>;
  loadViewportPanelMemory(ownerScope?: string): Promise<StudioViewportPanelMemoryState>;
  saveViewportPanelMemory(state: StudioViewportPanelMemoryState, ownerScope?: string): Promise<void>;
}

function parseJson(raw: string | null): unknown {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

function normalizeServerAiProvider(value: unknown): StudioServerAiProviderPreference {
  return value === "anthropic"
    || value === "gemini"
    || value === "qwen"
    || value === "groq"
    || value === "sambanova"
    || value === "zai"
    || value === "mistral"
    || value === "cloudflare"
    || value === "openrouter"
    || value === "siliconflow"
    || value === "deepseek"
    ? value
    : "auto";
}

function favoriteFontsKey(userId: string | null): string {
  return userId === null ? "favorite-fonts:guest" : `favorite-fonts:user:${encodeURIComponent(userId)}`;
}

function normalizeFavoriteFonts(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  return partitionSerialStudioFontsByFavorite(value.filter((font): font is string => typeof font === "string"))
    .favorites.map(({ family }) => family);
}

function assetFavoritesKey(userId: string | null): string {
  return `asset-favorites:${studioAssetFavoriteStorageKey(userId)}`;
}

export function normalizeStudioPagePreviewSize(value: unknown): StudioPagePreviewSize {
  return STUDIO_PAGE_PREVIEW_SIZE_VALUES.includes(value as StudioPagePreviewSize)
    ? value as StudioPagePreviewSize
    : "comfortable";
}

/**
 * Builds the preferences repository over the same SQLite/OPFS KV table used by
 * the rest of Studio. Writes are serialized so rapid UI gestures cannot let an
 * older async write overtake the newest preference.
 */
export function createStudioUiPreferencesRepository(
  store: StudioAsyncKeyValueStore,
): StudioUiPreferencesRepository {
  let writeTail: Promise<void> = Promise.resolve();
  const enqueue = (key: string, value: string): Promise<void> => {
    const operation = writeTail.then(() => store.set(key, value));
    writeTail = operation.catch(() => undefined);
    return operation;
  };

  return Object.freeze({
    authority: "sqlite-opfs" as const,
    async loadAppSettings() {
      return normalizeStudioAppSettings(parseJson(await store.get(APP_SETTINGS_KEY)));
    },
    saveAppSettings(settings: StudioAppSettings) {
      return enqueue(
        APP_SETTINGS_KEY,
        JSON.stringify(normalizeStudioAppSettings(settings)),
      );
    },
    async loadAdvancedFillSettings() {
      return normalizeStudioAdvancedFillSettings(
        parseJson(await store.get(ADVANCED_FILL_SETTINGS_KEY)),
      );
    },
    saveAdvancedFillSettings(settings: StudioAdvancedFillSettings) {
      return enqueue(
        ADVANCED_FILL_SETTINGS_KEY,
        JSON.stringify(normalizeStudioAdvancedFillSettings(settings)),
      );
    },
    async loadAssetFavorites(userId: string | null) {
      return normalizeStudioAssetFavoriteState(
        parseJson(await store.get(assetFavoritesKey(userId))),
      );
    },
    saveAssetFavorites(userId: string | null, state: StudioAssetFavoriteState) {
      return enqueue(
        assetFavoritesKey(userId),
        JSON.stringify(normalizeStudioAssetFavoriteState(state)),
      );
    },
    async loadBooleanPreference(key: StudioUiBooleanPreferenceKey) {
      return await store.get(`boolean:${key}`) === "1";
    },
    saveBooleanPreference(key: StudioUiBooleanPreferenceKey, value: boolean) {
      return enqueue(`boolean:${key}`, value ? "1" : "0");
    },
    async loadBackgroundRecent() {
      return normalizeStudioBackgroundRecentState(parseJson(await store.get(BACKGROUND_RECENT_KEY)));
    },
    saveBackgroundRecent(state: StudioBackgroundRecentState) {
      return enqueue(
        BACKGROUND_RECENT_KEY,
        JSON.stringify(normalizeStudioBackgroundRecentState(state)),
      );
    },
    async loadBg3dEnginePreference() {
      return normalizeStudioBg3dEnginePreference(await store.get(BG3D_ENGINE_PREFERENCE_KEY));
    },
    saveBg3dEnginePreference(preference: StudioBg3dEnginePreference) {
      return enqueue(
        BG3D_ENGINE_PREFERENCE_KEY,
        normalizeStudioBg3dEnginePreference(preference),
      );
    },
    async loadCharmBar() {
      return normalizeStudioCharmBarState(parseJson(await store.get(CHARM_BAR_KEY)));
    },
    saveCharmBar(state: StudioCharmBarState) {
      return enqueue(CHARM_BAR_KEY, JSON.stringify(normalizeStudioCharmBarState(state)));
    },
    async loadFavoriteFonts(userId: string | null) {
      await writeTail;
      return normalizeFavoriteFonts(parseJson(await store.get(favoriteFontsKey(userId))));
    },
    saveFavoriteFonts(userId: string | null, fonts: readonly string[]) {
      return enqueue(favoriteFontsKey(userId), JSON.stringify(normalizeFavoriteFonts(fonts)));
    },
    async loadEffectFavorites() {
      return normalizeStudioEffectFavoriteState(parseJson(await store.get(EFFECT_FAVORITES_KEY)));
    },
    saveEffectFavorites(state: StudioEffectFavoriteState) {
      return enqueue(
        EFFECT_FAVORITES_KEY,
        JSON.stringify(normalizeStudioEffectFavoriteState(state)),
      );
    },
    async loadElementsRecent() {
      return normalizeStudioElementsRecentState(parseJson(await store.get(ELEMENTS_RECENT_KEY)));
    },
    saveElementsRecent(state: StudioElementsRecentState) {
      return enqueue(
        ELEMENTS_RECENT_KEY,
        JSON.stringify(normalizeStudioElementsRecentState(state)),
      );
    },
    async loadPagePreviewSize() {
      return normalizeStudioPagePreviewSize(await store.get(PAGE_PREVIEW_SIZE_KEY));
    },
    savePagePreviewSize(value: StudioPagePreviewSize) {
      return enqueue(PAGE_PREVIEW_SIZE_KEY, normalizeStudioPagePreviewSize(value));
    },
    async loadPrimaryTool() {
      return normalizeStudioRememberedPrimaryTool(await store.get(PRIMARY_TOOL_KEY));
    },
    savePrimaryTool(tool: StudioRememberedPrimaryTool) {
      const normalized = normalizeStudioRememberedPrimaryTool(tool);
      // 정규화가 걸러 낸 값(예: `hand`)은 저장하지 않는다 — 기억이 없는 상태가 정답이다.
      return normalized === null ? Promise.resolve() : enqueue(PRIMARY_TOOL_KEY, normalized);
    },
    async loadRecentColors(ownerScope?: string) {
      const key = ownerScope ? `${RECENT_COLORS_KEY}:${encodeURIComponent(ownerScope)}` : RECENT_COLORS_KEY;
      return normalizeRecentColors(parseJson(await store.get(key)));
    },
    saveRecentColors(colors: readonly string[], ownerScope?: string) {
      const key = ownerScope ? `${RECENT_COLORS_KEY}:${encodeURIComponent(ownerScope)}` : RECENT_COLORS_KEY;
      return enqueue(key, JSON.stringify(normalizeRecentColors(colors)));
    },
    async loadServerAiProvider() {
      return normalizeServerAiProvider(await store.get(SERVER_AI_PROVIDER_KEY));
    },
    saveServerAiProvider(provider: StudioServerAiProviderPreference) {
      return enqueue(SERVER_AI_PROVIDER_KEY, normalizeServerAiProvider(provider));
    },
    async loadViewportPanelMemory(ownerScope?: string) {
      const key = `${VIEWPORT_PANEL_MEMORY_KEY}:${encodeURIComponent(ownerScope || "guest")}`;
      return normalizeStudioViewportPanelMemoryState(parseJson(await store.get(key)));
    },
    saveViewportPanelMemory(state: StudioViewportPanelMemoryState, ownerScope?: string) {
      const key = `${VIEWPORT_PANEL_MEMORY_KEY}:${encodeURIComponent(ownerScope || "guest")}`;
      return enqueue(key, JSON.stringify(normalizeStudioViewportPanelMemoryState(state)));
    },
  });
}

let sharedRepository: Promise<StudioUiPreferencesRepository> | null = null;

export function acquireProductStudioUiPreferencesRepository(): Promise<StudioUiPreferencesRepository> {
  sharedRepository ??= acquireStudioUiPreferencesDatabase().then((database) =>
    createStudioUiPreferencesRepository(
      database.asAsyncKeyValueStore(STUDIO_UI_PREFERENCES_SQLITE_NAMESPACE),
    ));
  return sharedRepository;
}

/** Test/session seam; does not close the shared database owned by the app runtime. */
export function resetStudioUiPreferencesRepositoryForTests(): void {
  sharedRepository = null;
}
