import { describe, expect, it, vi } from "vitest";

import {
  createEmptyStudioCharmBarState,
  createStudioCharmId,
  normalizeStudioCharmBarState,
} from "../charm/studio-charm-model";
import { DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS } from "../fill/advanced-fill-settings";
import { defaultStudioAppSettings } from "../studio-app-settings";
import {
  createStudioAssetFavoriteId,
  normalizeStudioAssetFavoriteState,
} from "../assets/asset-favorites";
import { createStudioEffectId } from "../workspace/effect-favorites";
import {
  STUDIO_PAGE_PREVIEW_SIZE_VALUES,
  createStudioUiPreferencesRepository,
  normalizeStudioPagePreviewSize,
} from "../studio-ui-preferences-sqlite";

import type { StudioAsyncKeyValueStore } from "../workspace/local-database";

function memoryStore(initial: Readonly<Record<string, string>> = {}): {
  readonly values: Map<string, string>;
  readonly store: StudioAsyncKeyValueStore;
} {
  const values = new Map(Object.entries(initial));
  return {
    values,
    store: {
      get: vi.fn(async (key) => values.get(key) ?? null),
      set: vi.fn(async (key, value) => {
        values.set(key, value);
      }),
      delete: vi.fn(async (key) => {
        values.delete(key);
      }),
    },
  };
}

describe("Studio SQLite UI preferences", () => {
  it("normalizes and separates favorite fonts across users and the guest scope", async () => {
    const fixture = memoryStore({ "favorite-fonts:user:broken": "not json" });
    const repository = createStudioUiPreferencesRepository(fixture.store);
    await expect(repository.loadFavoriteFonts("broken")).resolves.toEqual([]);
    const pending = repository.saveFavoriteFonts("guest", ["NanumGothic", "NanumGothic", "invalid"]);
    await expect(repository.loadFavoriteFonts("guest")).resolves.toEqual(["NanumGothic"]);
    await pending;
    await repository.saveFavoriteFonts(null, ["ChosunBg"]);
    await expect(repository.loadFavoriteFonts(null)).resolves.toEqual(["ChosunBg"]);
    await expect(repository.loadFavoriteFonts("guest")).resolves.toEqual(["NanumGothic"]);
    await expect(repository.loadFavoriteFonts("different")).resolves.toEqual([]);
  });
  it("round-trips normalized application settings without a browser-storage authority", async () => {
    const fixture = memoryStore();
    const repository = createStudioUiPreferencesRepository(fixture.store);
    const settings = defaultStudioAppSettings();
    settings.general.densityMode = "simple";
    settings.other.pressureCurve = 1.75;
    settings.toolbar.visibleIds = ["pen", "eraser"];

    await repository.saveAppSettings(settings);
    await expect(repository.loadAppSettings()).resolves.toMatchObject({
      general: { densityMode: "simple" },
      other: { pressureCurve: 1.75 },
      toolbar: { visibleIds: ["pen", "eraser"] },
    });
    expect(fixture.values.has("app-settings")).toBe(true);
  });

  it("normalizes malformed version-less settings onto the current input defaults", async () => {
    // 출시 전 레거시 정리(#3636)로 schema-1 입력 호환 분기가 제거됐다. `schemaVersion`이 없는 기록도
    // 손상 필드만 버리고 현재 기본 입력(휠 이동·세 손가락 다시 실행)으로 정규화한다.
    const fixture = memoryStore({
      "app-settings": JSON.stringify({
        general: { densityMode: "unknown" },
        other: { pressureCurve: Number.POSITIVE_INFINITY },
        toolbar: { visibleIds: ["not-a-tool"] },
      }),
    });
    const repository = createStudioUiPreferencesRepository(fixture.store);

    const defaults = defaultStudioAppSettings();
    await expect(repository.loadAppSettings()).resolves.toEqual({
      ...defaults,
      toolbar: { ...defaults.toolbar, configured: true, archivedIds: ["not-a-tool"] },
    });
  });

  it("normalizes malformed schema-2 settings to the current safe defaults", async () => {
    const fixture = memoryStore({
      "app-settings": JSON.stringify({
        schemaVersion: 2,
        general: { densityMode: "unknown" },
        mouse: { wheel: "spin" },
        other: { pressureCurve: Number.POSITIVE_INFINITY },
        touch: { twoFinger: "undo-redo-ish", twoFingerTap: "shake", threeFinger: "explode" },
        toolbar: { visibleIds: ["not-a-tool"] },
      }),
    });
    const repository = createStudioUiPreferencesRepository(fixture.store);

    const defaults = defaultStudioAppSettings();
    await expect(repository.loadAppSettings()).resolves.toEqual({
      ...defaults, toolbar: { ...defaults.toolbar, configured: true, archivedIds: ["not-a-tool"] },
    });
  });

  it("round-trips advanced fill settings and normalizes unsafe values", async () => {
    const fixture = memoryStore();
    const repository = createStudioUiPreferencesRepository(fixture.store);
    await repository.saveAdvancedFillSettings({
      ...DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS,
      tolerance: 77,
      closeGapPx: 4,
    });
    await expect(repository.loadAdvancedFillSettings()).resolves.toMatchObject({
      tolerance: 77,
      closeGapPx: 4,
    });

    fixture.values.set("advanced-fill-settings", JSON.stringify({ tolerance: 9999 }));
    await expect(repository.loadAdvancedFillSettings()).resolves.toEqual(
      DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS,
    );
  });

  it("scopes asset favorites by owner and keeps only canonical ids", async () => {
    const fixture = memoryStore();
    const repository = createStudioUiPreferencesRepository(fixture.store);
    const local = createStudioAssetFavoriteId("local", "asset-1");
    const raster = createStudioAssetFavoriteId("raster", "pack-2");
    await repository.saveAssetFavorites("user-a", normalizeStudioAssetFavoriteState({
      version: 1,
      ids: [local, raster],
    }));

    await expect(repository.loadAssetFavorites("user-a")).resolves.toEqual({
      version: 1,
      ids: [local, raster],
    });
    await expect(repository.loadAssetFavorites("user-b")).resolves.toEqual({
      version: 1,
      ids: [],
    });
  });

  it("persists bounded UI booleans, recent colors and server provider selection", async () => {
    const fixture = memoryStore();
    const repository = createStudioUiPreferencesRepository(fixture.store);
    await repository.saveBooleanPreference("ai-notice-acknowledged", true);
    await repository.saveBooleanPreference("comment-pins-hidden", false);
    await repository.saveRecentColors(["#ABC", "bad", "#aabbcc", "#112233"]);
    await repository.saveServerAiProvider("deepseek");

    await expect(
      repository.loadBooleanPreference("ai-notice-acknowledged"),
    ).resolves.toBe(true);
    await expect(
      repository.loadBooleanPreference("comment-pins-hidden"),
    ).resolves.toBe(false);
    await expect(repository.loadRecentColors()).resolves.toEqual(["#aabbcc", "#112233"]);
    await expect(repository.loadServerAiProvider()).resolves.toBe("deepseek");

    fixture.values.set("server-ai-provider", "unknown");
    await expect(repository.loadServerAiProvider()).resolves.toBe("auto");
  });

  it("round-trips background recents with normalization and no localStorage dependency", async () => {
    const fixture = memoryStore();
    const repository = createStudioUiPreferencesRepository(fixture.store);
    await repository.saveBackgroundRecent({
      version: 1,
      ids: ["g-sunset", "g-sunset", "s-paper"],
    });
    await expect(repository.loadBackgroundRecent()).resolves.toEqual({
      version: 1,
      ids: ["g-sunset", "s-paper"],
    });
    expect(repository.authority).toBe("sqlite-opfs");
  });

  it("round-trips effect favorites and recent order", async () => {
    const fixture = memoryStore();
    const repository = createStudioUiPreferencesRepository(fixture.store);
    const blur = createStudioEffectId("filter", "blur");
    const levels = createStudioEffectId("adjustment", "levels");
    await repository.saveEffectFavorites({ version: 1, favorites: [blur], recent: [levels] });
    await expect(repository.loadEffectFavorites()).resolves.toEqual({
      version: 1,
      favorites: [blur],
      recent: [levels],
    });
  });

  it("keeps the charm bar under its own key and never touches the existing favorites", async () => {
    const focus = createStudioCharmId("fx", "radial-focus");
    const tear = createStudioCharmId("emoji", "1f4a7");
    const local = createStudioAssetFavoriteId("local", "asset-1");
    const blur = createStudioEffectId("filter", "blur");
    const fixture = memoryStore();
    const repository = createStudioUiPreferencesRepository(fixture.store);
    await repository.saveAssetFavorites("user-a", normalizeStudioAssetFavoriteState({ version: 1, ids: [local] }));
    await repository.saveEffectFavorites({ version: 1, favorites: [blur], recent: [] });
    const favoriteSnapshot = new Map([...fixture.values].filter(([key]) => key !== "charm-bar"));

    await expect(repository.loadCharmBar()).resolves.toEqual(createEmptyStudioCharmBarState());
    await repository.saveCharmBar(normalizeStudioCharmBarState({
      version: 1,
      charms: [tear, focus, tear],
      open: true,
      starterSettled: true,
    }));
    await expect(repository.loadCharmBar()).resolves.toEqual({
      version: 1,
      charms: [tear, focus],
      open: true,
      starterSettled: true,
    });
    expect(JSON.parse(fixture.values.get("charm-bar") ?? "null")).toEqual({
      version: 1,
      charms: [tear, focus],
      open: true,
      starterSettled: true,
    });
    // 고정 목록은 참조(ID)만 저장한다: 소재 본문이나 권리 정보를 복제하지 않는다.
    expect(fixture.values.get("charm-bar")).not.toMatch(/svg|data:|license/iu);
    expect(new Map([...fixture.values].filter(([key]) => key !== "charm-bar"))).toEqual(favoriteSnapshot);
  });

  it("drops malformed charm entries and fails closed to an empty bar", async () => {
    const fixture = memoryStore({
      "charm-bar": JSON.stringify({
        version: 1,
        charms: ["fx:ok", "fx:ok", "unknown:kind", "fx:bad id", 7, null, "emoji:1f4a7"],
        open: "yes",
        starterSettled: 1,
      }),
    });
    const repository = createStudioUiPreferencesRepository(fixture.store);
    await expect(repository.loadCharmBar()).resolves.toEqual({
      version: 1,
      charms: ["fx:ok", "emoji:1f4a7"],
      open: false,
      starterSettled: false,
    });
    fixture.values.set("charm-bar", "{broken");
    await expect(repository.loadCharmBar()).resolves.toEqual(createEmptyStudioCharmBarState());
    fixture.values.set("charm-bar", JSON.stringify({ version: 2, charms: ["fx:ok"], open: true }));
    await expect(repository.loadCharmBar()).resolves.toEqual(createEmptyStudioCharmBarState());
  });

  it("round-trips element recents without probing the retired browser-storage envelope", async () => {
    const fixture = memoryStore();
    const repository = createStudioUiPreferencesRepository(fixture.store);
    await repository.saveElementsRecent({
      version: 1,
      ids: ["shape-star", "shape-star", "frame-film"],
    });
    await expect(repository.loadElementsRecent()).resolves.toEqual({
      version: 1,
      ids: ["shape-star", "frame-film"],
    });
    expect(fixture.values.has("elements-recent")).toBe(true);
  });

  it.each(STUDIO_PAGE_PREVIEW_SIZE_VALUES)("round-trips page preview size %s", async (value) => {
    const fixture = memoryStore();
    const repository = createStudioUiPreferencesRepository(fixture.store);
    await repository.savePagePreviewSize(value);
    await expect(repository.loadPagePreviewSize()).resolves.toBe(value);
  });

  it("round-trips the remembered primary tool and reports no memory before a first pick", async () => {
    const fixture = memoryStore();
    const repository = createStudioUiPreferencesRepository(fixture.store);

    await expect(repository.loadPrimaryTool()).resolves.toBeNull();
    await repository.savePrimaryTool("draw");
    await expect(repository.loadPrimaryTool()).resolves.toBe("draw");
    expect(fixture.values.get("primary-tool")).toBe("draw");
    await repository.savePrimaryTool("select");
    await expect(repository.loadPrimaryTool()).resolves.toBe("select");
  });

  it("treats an unknown persisted primary tool as no memory at all", async () => {
    const fixture = memoryStore({ "primary-tool": "hand" });
    const repository = createStudioUiPreferencesRepository(fixture.store);

    // `hand` 는 잠깐 쓰는 보조 동작이라 다음 세션의 시작 도구가 되면 안 된다.
    await expect(repository.loadPrimaryTool()).resolves.toBeNull();
  });

  it("fails closed to defaults for malformed persisted values", async () => {
    const fixture = memoryStore({
      "background-recent": "{bad",
      "effect-favorites": JSON.stringify({ favorites: ["bad:id:shape"] }),
      "elements-recent": JSON.stringify({ version: 1, ids: [null, "", "shape-star"] }),
      "page-preview-size": "giant",
    });
    const repository = createStudioUiPreferencesRepository(fixture.store);
    await expect(repository.loadBackgroundRecent()).resolves.toEqual({ version: 1, ids: [] });
    await expect(repository.loadEffectFavorites()).resolves.toEqual({
      version: 1,
      favorites: [],
      recent: [],
    });
    await expect(repository.loadElementsRecent()).resolves.toEqual({
      version: 1,
      ids: ["shape-star"],
    });
    await expect(repository.loadPagePreviewSize()).resolves.toBe("comfortable");
    expect(normalizeStudioPagePreviewSize(null)).toBe("comfortable");
  });

  it("serializes rapid writes so an older operation cannot overtake the latest", async () => {
    const values = new Map<string, string>();
    let releaseFirst!: () => void;
    let markFirstStarted!: () => void;
    const firstStarted = new Promise<void>((resolve) => { markFirstStarted = resolve; });
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    let calls = 0;
    const store: StudioAsyncKeyValueStore = {
      get: async (key) => values.get(key) ?? null,
      set: async (key, value) => {
        calls += 1;
        if (calls === 1) {
          markFirstStarted();
          await firstGate;
        }
        values.set(key, value);
      },
      delete: async (key) => { values.delete(key); },
    };
    const repository = createStudioUiPreferencesRepository(store);
    const first = repository.savePagePreviewSize("compact");
    const second = repository.savePagePreviewSize("large");
    await firstStarted;
    releaseFirst();
    await Promise.all([first, second]);
    await expect(repository.loadPagePreviewSize()).resolves.toBe("large");
  });

  it("propagates SQLite write failures instead of pretending a preference was saved", async () => {
    const fixture = memoryStore();
    fixture.store.set = vi.fn(async () => {
      throw new Error("SQLITE_FULL");
    });
    const repository = createStudioUiPreferencesRepository(fixture.store);
    await expect(repository.savePagePreviewSize("large")).rejects.toThrow("SQLITE_FULL");
  });
});
