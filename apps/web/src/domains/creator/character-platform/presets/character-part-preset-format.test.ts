import { describe, expect, it } from "vitest";

import { CHARACTER_SLOT_KINDS } from "../sculpt-workspace/character-sculpt-contract";
import { planCharacterPresetApplication } from "../sculpt-workspace/character-sculpt-preset-plan";
import { CHARACTER_SHAPER_EMPTY_SNAPSHOT } from "../sculpt-workspace/character-binding-defaults";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "../sculpt-workspace/character-sculpt-capability";
import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../document/character-document";
import {
  CHARACTER_PART_PRESET_VERSION,
  applyCharacterPartPreset,
  characterPartPresetHasInk,
  characterPartPresetHasRecipe,
  createCharacterBundlePreset,
  isCharacterPartPreset,
  migrateCharacterPartPreset,
  parseCharacterPartPreset,
  parseCharacterPartPresetV1,
} from "./character-part-preset";
import { createCharacterPartPresetStore, CHARACTER_PART_PRESET_STORAGE_KEY } from "./character-part-preset-store";

import type { CharacterRecipe } from "../sculpt-workspace/character-sculpt-contract";
import type { CharacterPartPresetInk } from "./character-part-preset-ink";

function document(eyes: string, nose: string | null = null) {
  const recipe: CharacterRecipe = {
    version: 1,
    slots: Object.fromEntries(CHARACTER_SLOT_KINDS.map((slot) => [slot, slot === "accessory" ? [] : slot === "eyes" ? eyes : slot === "nose" ? nose : null])) as unknown as CharacterRecipe["slots"],
    colors: { skin: "#f4c8a8", hairBase: "#221a18", hairTip: null, iris: "#5a3a2a", top: null, bottom: null, shoes: null },
    handSide: "both",
  };
  return createCharacterDocumentV2({
    documentId: `doc-${eyes}`,
    model: { assetId: "character:lumi", assetVersion: "1.0.0", contentSha256: null, mode: "compatible" },
    compatibility: { grade: "A", supported: ["identity"], partial: [], unsupported: [], sourceRevision: "manifest-1" },
    recipe: projectCharacterRecipeV1(recipe),
    colors: recipe.colors,
    customControls: { "morph.eyeSize": 0.4, "morph.noseWidth": 0.5, "face.jawWidth": 0.2 },
    now: "2026-12-03T00:00:00.000Z",
  });
}

const style = {
  color: "#111111", widthMode: "surface" as const, baseWidth: 0.01, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0,
  pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round" as const, join: "round" as const, frontFacesOnly: true,
};
const ink: CharacterPartPresetInk = {
  parts: ["face:eyes", "face:brows", "face:eye-creases"],
  strokes: [{ partScope: { kind: "face", region: "brows", side: "left" }, style, mesh: { path: "Head/Face", topology: "conn:1:3:a" }, anchors: [[0, 0.2, 0.3, 0.5, 1], [0, 0.4, 0.3, 0.5, 1]], canonical: [[0, 1], [0.5, 1]] }],
};
const THUMBNAIL = `data:image/webp;base64,${"A".repeat(64)}`;

/** 형식 1 시절에 저장된 프리셋(펜선 · 묶음 · 썸네일 없음). */
const LEGACY = Object.freeze({
  schemaVersion: 1, presetId: "eyes:old", version: 3, kind: "slot", name: "예전 고양이 눈", description: "",
  sourceModel: { assetId: "character:lumi", assetVersion: "1.0.0", topologyFamily: null },
  payload: { slot: "eyes", selections: [{ entryId: "eyes:cat", entryVersion: "1", providerId: "toonstudio-builtin", catalogRevision: "character-slot-catalog-v1" }], controls: { "morph.eyeSize": 0.7 } },
  compatibility: { topologyFamilies: [], requiredCapabilities: [], allowPartial: true },
  tags: [], scope: "personal", createdAt: "2026-09-08T00:00:00.000Z", updatedAt: "2026-09-08T00:00:00.000Z",
});

class MemoryStorage {
  readonly values = new Map<string, string>();
  async get(key: string): Promise<string | null> { return this.values.get(key) ?? null; }
  async set(key: string, value: string): Promise<void> { this.values.set(key, value); }
  async delete(key: string): Promise<void> { this.values.delete(key); }
}

describe("파츠 프리셋 형식 1 → 2", () => {
  it("형식 1 을 읽어 형식 2 로 올리고 값은 그대로 둔다", () => {
    expect(isCharacterPartPreset(LEGACY)).toBe(true);
    const migrated = parseCharacterPartPreset(JSON.parse(JSON.stringify(LEGACY)));
    expect(migrated.schemaVersion).toBe(CHARACTER_PART_PRESET_VERSION);
    expect({ ...migrated, schemaVersion: 1 }).toEqual(LEGACY);
    expect(migrateCharacterPartPreset(migrated)).toBe(migrated);
    // 호환 이름은 형태를 바꾸지 않는다(프로젝트 파일은 저장된 그대로 옮긴다).
    expect(parseCharacterPartPresetV1(LEGACY)).toBe(LEGACY);
    const applied = applyCharacterPartPreset(document("eyes:round"), migrated);
    expect(applied.ok).toBe(true);
    expect(applied.document.recipe.slots.eyes?.entryId).toBe("eyes:cat");
    expect(applied.document.customControls["morph.eyeSize"]).toBe(0.7);
  });

  it("형식 1 에 형식 2 필드가 있거나 펜선 · 썸네일이 틀리면 거부한다", () => {
    expect(isCharacterPartPreset({ ...LEGACY, payload: { ...LEGACY.payload, ink } })).toBe(false);
    expect(isCharacterPartPreset({ ...LEGACY, kind: "bundle" })).toBe(false);
    expect(isCharacterPartPreset({ ...LEGACY, schemaVersion: 2, payload: { ...LEGACY.payload, ink } })).toBe(true);
    expect(isCharacterPartPreset({ ...LEGACY, schemaVersion: 2, payload: { ...LEGACY.payload, ink: { ...ink, strokes: [{ ...ink.strokes[0], anchors: [] }] } } })).toBe(false);
    expect(isCharacterPartPreset({ ...LEGACY, schemaVersion: 2, thumbnail: "javascript:alert(1)" })).toBe(false);
    expect(isCharacterPartPreset({ ...LEGACY, schemaVersion: 2, thumbnail: THUMBNAIL })).toBe(true);
    expect(isCharacterPartPreset({ ...LEGACY, schemaVersion: 3 })).toBe(false);
  });

  it("저장소는 형식 1 라이브러리를 읽어 형식 2 로 보여 주고, 다음 저장 때 형식 2 로 쓴다", async () => {
    const storage = new MemoryStorage();
    storage.values.set(CHARACTER_PART_PRESET_STORAGE_KEY, JSON.stringify([LEGACY]));
    const store = createCharacterPartPresetStore(async () => storage);
    await store.refresh();
    expect(store.getSnapshot().status).toBe("ready");
    expect(store.list()[0]?.schemaVersion).toBe(2);
    expect(store.list({ slot: "eyes" })).toHaveLength(1);
    const bundle = createCharacterBundlePreset({ presetId: "bundle:new", name: "새 눈 묶음", scope: "team", document: document("eyes:cat"), parts: ["eyes", "brows"], ink });
    await store.save(bundle);
    const written = JSON.parse(storage.values.get(CHARACTER_PART_PRESET_STORAGE_KEY) ?? "[]") as { schemaVersion: number; presetId: string }[];
    expect(written.map((item) => [item.presetId, item.schemaVersion])).toEqual([["bundle:new", 2], ["eyes:old", 2]]);
  });
});

describe("파츠 묶음 프리셋", () => {
  it("고른 파츠의 슬롯 선택 · 세부 조절 · 색과 펜선 · 썸네일을 한 묶음으로 담는다", () => {
    const preset = createCharacterBundlePreset({
      presetId: "bundle:eyes", name: "  차가운   눈 묶음 ", scope: "project", document: document("eyes:cat", "nose:high"),
      parts: ["eyes", "brows", "eye-creases", "nose", "unknown-part"], ink, thumbnail: THUMBNAIL, now: "2026-12-03T00:00:00.000Z",
    });
    expect(preset).toMatchObject({ kind: "bundle", name: "차가운 눈 묶음", scope: "project", schemaVersion: 2, thumbnail: THUMBNAIL });
    expect(preset.payload.parts).toEqual(["eyes", "brows", "eye-creases", "nose"]);
    expect(preset.payload.slots?.map((group) => [group.slot, group.selections[0]?.entryId])).toEqual([["eyes", "eyes:cat"], ["nose", "nose:high"]]);
    expect(preset.payload.controls).toEqual({ "morph.eyeSize": 0.4, "morph.noseWidth": 0.5 });
    expect(preset.payload.colors).toEqual({ iris: "#5a3a2a" });
    expect(preset.payload.ink).toBe(ink);
    expect(isCharacterPartPreset(JSON.parse(JSON.stringify(preset)))).toBe(true);
    // 프로젝트 파일 경로(저장된 형식 그대로 옮긴다)도 형식 2 묶음을 펜선 · 썸네일째 그대로 읽는다.
    expect(parseCharacterPartPresetV1(JSON.parse(JSON.stringify(preset)))).toEqual(preset);
    expect(characterPartPresetHasRecipe(preset)).toBe(true);
    expect(characterPartPresetHasInk(preset)).toBe(true);

    const applied = applyCharacterPartPreset(document("eyes:round"), preset);
    expect(applied.ok).toBe(true);
    expect(applied.document.recipe.slots.eyes?.entryId).toBe("eyes:cat");
    expect(applied.document.recipe.slots.nose?.entryId).toBe("nose:high");
  });

  it("펜선 전용 파츠만 고르면 펜선이 있어야 저장되고, 적용 계획은 레시피를 바꾸지 않는다", () => {
    expect(() => createCharacterBundlePreset({ presetId: "bundle:none", name: "빈 묶음", scope: "personal", document: document("eyes:cat"), parts: ["brows"] })).toThrow("펜선");
    expect(() => createCharacterBundlePreset({ presetId: "bundle:none", name: "빈 묶음", scope: "personal", document: document("eyes:cat"), parts: [] })).toThrow("파츠");
    const inkOnly = createCharacterBundlePreset({ presetId: "bundle:brows", name: "눈썹 선", scope: "personal", document: document("eyes:cat"), parts: ["brows", "eye-creases"], ink });
    expect(characterPartPresetHasRecipe(inkOnly)).toBe(false);
    const plan = planCharacterPresetApplication(document("eyes:round"), inkOnly, EMPTY_CHARACTER_CAPABILITY_PROFILE, {
      snapshot: CHARACTER_SHAPER_EMPTY_SNAPSHOT, handSide: "both",
    });
    expect(plan).toEqual({ steps: [], colors: {}, requiredHostMethods: [] });
  });

  it("파싱 경계에서 프리셋 펜선의 잘못된 partScope.side 를 정규화해 제거한다", () => {
    const preset = createCharacterBundlePreset({
      presetId: "bundle:dirty-side",
      name: "방향 정리 묶음",
      scope: "personal",
      document: document("eyes:cat"),
      parts: ["eyes"],
      ink,
    });
    const dirtyStroke = {
      ...ink.strokes[0]!,
      partScope: { kind: "face", region: "eyes", side: "invalid-side" },
    };
    const dirty = JSON.parse(JSON.stringify({
      ...preset,
      payload: { ...preset.payload, ink: { ...ink, strokes: [dirtyStroke] } },
    })) as unknown;

    const parsedV2 = parseCharacterPartPreset(dirty);
    expect(parsedV2.payload.ink?.strokes[0]?.partScope).toEqual({ kind: "face", region: "eyes" });

    const parsedV1 = parseCharacterPartPresetV1(dirty);
    expect(parsedV1.payload.ink?.strokes[0]?.partScope).toEqual({ kind: "face", region: "eyes" });
  });
});
