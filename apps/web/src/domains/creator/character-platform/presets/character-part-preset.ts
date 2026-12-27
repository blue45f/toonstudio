import { compareCodeUnitStrings } from "@/shared/lib/compare-code-unit-strings";

import { characterPresetPartById } from "./character-part-preset-bundle";
import { parseCharacterPartPresetInk, type CharacterPartPresetInk } from "./character-part-preset-ink";
import {
  CHARACTER_SLOT_KINDS,
  type CharacterSlotKind,
} from "../sculpt-workspace/character-sculpt-contract";
import type {
  CharacterDocumentV2,
  CharacterSlotSelectionV2,
} from "../document/character-document";

/**
 * 프리셋 형식 2(G12): 묶음 파츠(`parts` · `slots`), 선택 펜선 블록(`ink`), 썸네일을 더했다.
 * 형식 1 은 그대로 읽힌다. 라이브러리에 들일 때 `parseCharacterPartPreset` 이 2 로 올린다(필드는 그대로다).
 */
export const CHARACTER_PART_PRESET_VERSION = 2 as const;
export const CHARACTER_PART_PRESET_LEGACY_VERSION = 1 as const;
export type CharacterPresetScope = "personal" | "project" | "team";
export const CHARACTER_PRESET_SCOPES: readonly CharacterPresetScope[] = Object.freeze(["personal", "project", "team"]);
export type CharacterPresetKind =
  | "slot"
  | "bundle"
  | "palette"
  | "outfit"
  | "expression"
  | "partial-pose"
  | "full-pose"
  | "hand-grip"
  | "character-variant"
  | "camera-shot";
const PRESET_KINDS: readonly string[] = ["slot", "bundle", "palette", "outfit", "expression", "partial-pose", "full-pose", "hand-grip", "character-variant", "camera-shot"];
/** 썸네일 data URL 상한. 라이브러리 전체 2 MiB 안에 묶음 수십 개가 들어가게 작게 둔다. */
export const CHARACTER_PART_PRESET_THUMBNAIL_MAX_CHARS = 96 * 1024;
const THUMBNAIL_PREFIX = /^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/u;

export interface CharacterPartPresetCompatibility {
  readonly topologyFamilies: readonly string[];
  readonly requiredCapabilities: readonly string[];
  readonly allowPartial: boolean;
}

/** 묶음 프리셋의 슬롯 하나. 단일 슬롯 프리셋은 payload 의 `slot` · `selections` 를 쓴다. */
export interface CharacterPartPresetSlotGroup {
  readonly slot: CharacterSlotKind;
  readonly selections: readonly CharacterSlotSelectionV2[];
}

export interface CharacterPartPresetPayload {
  readonly slot?: CharacterSlotKind;
  readonly selections?: readonly CharacterSlotSelectionV2[];
  readonly handPose?: CharacterDocumentV2["recipe"]["handPose"];
  readonly controls?: Readonly<Record<string, number>>;
  readonly colors?: Readonly<Record<string, string | null>>;
  readonly expression?: CharacterDocumentV2["expression"];
  readonly pose?: CharacterDocumentV2["pose"];
  readonly cameraShotId?: string | null;
  /** 묶음 프리셋: 체크리스트에서 고른 파츠 id(`character-part-preset-bundle.ts`). */
  readonly parts?: readonly string[];
  /** 묶음 프리셋: 슬롯별 선택. */
  readonly slots?: readonly CharacterPartPresetSlotGroup[];
  /** 파츠에 그린 3D 펜선(형식 2). */
  readonly ink?: CharacterPartPresetInk;
}

export interface CharacterPartPreset {
  readonly schemaVersion: typeof CHARACTER_PART_PRESET_VERSION | typeof CHARACTER_PART_PRESET_LEGACY_VERSION;
  readonly presetId: string;
  readonly version: number;
  readonly kind: CharacterPresetKind;
  readonly name: string;
  readonly description: string;
  readonly sourceModel: {
    readonly assetId: string;
    readonly assetVersion: string;
    readonly topologyFamily: string | null;
  };
  readonly payload: CharacterPartPresetPayload;
  readonly compatibility: CharacterPartPresetCompatibility;
  readonly tags: readonly string[];
  readonly scope: CharacterPresetScope;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** 저장할 때 관련 파츠 영역을 그때의 카메라로 그린 썸네일(data URL, 형식 2). */
  readonly thumbnail?: string;
}

/** @deprecated 호환 이름이다. 형식 1 · 2 를 모두 담는 `CharacterPartPreset` 과 같다. */
export type CharacterPartPresetV1 = CharacterPartPreset;

export interface CreateCharacterPartPresetInput {
  readonly presetId: string;
  readonly name: string;
  readonly description?: string;
  readonly kind: CharacterPresetKind;
  readonly scope: CharacterPresetScope;
  readonly document: CharacterDocumentV2;
  readonly slot?: CharacterSlotKind;
  readonly includeColors?: boolean;
  readonly includeControls?: boolean;
  readonly tags?: readonly string[];
  readonly now?: string;
}

export interface ApplyCharacterPartPresetResult {
  readonly ok: boolean;
  readonly document: CharacterDocumentV2;
  readonly applied: readonly string[];
  readonly skipped: readonly { readonly path: string; readonly reason: string }[];
}

export class CharacterPartPresetError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "CharacterPartPresetError";
  }
}

function cleanText(value: string, maximum: number): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").slice(0, maximum);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isString(value: unknown, maximum = 256): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maximum;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function cloneSelection(value: CharacterSlotSelectionV2): CharacterSlotSelectionV2 {
  return Object.freeze({
    ...value,
    overrides: value.overrides ? Object.freeze({ ...value.overrides }) : undefined,
  });
}

function cloneHandPose(handPose: CharacterDocumentV2["recipe"]["handPose"]): CharacterDocumentV2["recipe"]["handPose"] {
  return Object.freeze({
    ...(handPose.left ? { left: cloneSelection(handPose.left) } : {}),
    ...(handPose.right ? { right: cloneSelection(handPose.right) } : {}),
  });
}

export function characterPresetSlotSelections(document: CharacterDocumentV2, slot: CharacterSlotKind): readonly CharacterSlotSelectionV2[] {
  if (slot === "accessory") return document.recipe.accessories.map(cloneSelection);
  const value = document.recipe.slots[slot as keyof CharacterDocumentV2["recipe"]["slots"]];
  return value ? [cloneSelection(value)] : [];
}

export function characterPresetSlotControls(
  document: CharacterDocumentV2,
  slot: CharacterSlotKind | undefined,
): Readonly<Record<string, number>> {
  if (!slot) return Object.freeze({ ...document.customControls });
  const prefixes: Readonly<Record<string, readonly string[]>> = {
    "face-shape": ["face."],
    eyes: ["morph.eye", "face.eye"],
    irises: ["morph.iris"],
    nose: ["morph.nose"],
    mouth: ["morph.mouth", "morph.lip"],
    ears: ["morph.ear"],
    hair: ["hair."],
    body: ["body.", "proportion."],
  };
  const allowed = prefixes[slot] ?? [];
  return Object.freeze(Object.fromEntries(
    Object.entries(document.customControls).filter(([key]) => allowed.some((prefix) => key.startsWith(prefix))),
  ));
}

function colorKeysForSlot(slot: CharacterSlotKind | undefined): readonly string[] {
  if (!slot) return ["skin", "hairBase", "hairTip", "iris", "top", "bottom", "shoes"];
  const map: Partial<Record<CharacterSlotKind, readonly string[]>> = {
    "face-shape": ["skin"],
    eyes: ["iris"],
    irises: ["iris"],
    hair: ["hairBase", "hairTip"],
    top: ["top"],
    bottom: ["bottom"],
    shoes: ["shoes"],
  };
  return map[slot] ?? [];
}

export function characterPresetSlotColors(
  document: CharacterDocumentV2,
  slot: CharacterSlotKind | undefined,
): Readonly<Record<string, string | null>> {
  const keys = new Set(colorKeysForSlot(slot));
  return Object.freeze(Object.fromEntries(
    Object.entries(document.colors).filter(([key]) => keys.has(key)),
  ));
}

export function createCharacterPartPreset(
  input: CreateCharacterPartPresetInput,
): CharacterPartPreset {
  const presetId = cleanText(input.presetId, 128);
  const name = cleanText(input.name, 60);
  if (!presetId || !name) {
    throw new CharacterPartPresetError("CHARACTER_PRESET_NAME", "프리셋 이름과 식별자가 필요해요.");
  }
  if (input.kind === "slot" && !input.slot) {
    throw new CharacterPartPresetError("CHARACTER_PRESET_SLOT", "파츠 프리셋에는 슬롯이 필요해요.");
  }
  const now = input.now ?? new Date().toISOString();
  const payload: CharacterPartPresetPayload = Object.freeze({
    slot: input.slot,
    selections: input.slot && input.slot !== "hand-pose" ? Object.freeze(characterPresetSlotSelections(input.document, input.slot)) : undefined,
    handPose: input.slot === "hand-pose" ? cloneHandPose(input.document.recipe.handPose) : undefined,
    controls: input.includeControls === false ? undefined : characterPresetSlotControls(input.document, input.slot),
    colors: input.includeColors === false ? undefined : characterPresetSlotColors(input.document, input.slot),
    expression: input.kind === "expression" ? input.document.expression : undefined,
    pose: input.kind === "partial-pose" || input.kind === "full-pose" || input.kind === "hand-grip"
      ? input.document.pose
      : undefined,
    cameraShotId: input.kind === "camera-shot" ? input.document.camera.activeShotId : undefined,
  });
  return presetEnvelope({ ...input, presetId, name }, payload, now);
}

function presetEnvelope(
  input: Pick<CreateCharacterPartPresetInput, "presetId" | "name" | "description" | "kind" | "scope" | "document" | "tags">
    & { readonly thumbnail?: string },
  payload: CharacterPartPresetPayload,
  now: string,
): CharacterPartPreset {
  return Object.freeze({
    schemaVersion: CHARACTER_PART_PRESET_VERSION,
    presetId: input.presetId,
    version: 1,
    kind: input.kind,
    name: input.name,
    description: cleanText(input.description ?? "", 240),
    sourceModel: Object.freeze({
      assetId: input.document.model.assetId,
      assetVersion: input.document.model.assetVersion,
      topologyFamily: input.document.model.topologyFamily ?? null,
    }),
    payload,
    compatibility: Object.freeze({
      topologyFamilies: Object.freeze(input.document.model.topologyFamily ? [input.document.model.topologyFamily] : []),
      requiredCapabilities: Object.freeze(input.document.compatibility.supported.slice().sort(compareCodeUnitStrings)),
      allowPartial: input.document.model.mode === "compatible",
    }),
    tags: Object.freeze((input.tags ?? []).map((tag) => cleanText(tag, 40)).filter(Boolean).slice(0, 32)),
    scope: input.scope,
    createdAt: now,
    updatedAt: now,
    ...(input.thumbnail ? { thumbnail: input.thumbnail } : {}),
  });
}

export interface CreateCharacterBundlePresetInput {
  readonly presetId: string;
  readonly name: string;
  readonly description?: string;
  readonly scope: CharacterPresetScope;
  readonly document: CharacterDocumentV2;
  /** 체크리스트에서 고른 파츠 id. */
  readonly parts: readonly string[];
  /** 「파츠에 그린 펜선 포함」을 켰을 때 장면에서 담은 펜선 블록. */
  readonly ink?: CharacterPartPresetInk | null;
  readonly thumbnail?: string | null;
  readonly tags?: readonly string[];
  readonly now?: string;
}

/**
 * 묶음 프리셋을 만든다(G12). 고른 파츠 가운데 슬롯이 있는 파츠는 그 슬롯의 선택 · 세부 조절 · 색을 담고,
 * 펜선 블록은 호출자가 장면에서 담아 넘긴다. 담을 것이 하나도 없으면 오류다.
 */
export function createCharacterBundlePreset(input: CreateCharacterBundlePresetInput): CharacterPartPreset {
  const presetId = cleanText(input.presetId, 128);
  const name = cleanText(input.name, 60);
  if (!presetId || !name) {
    throw new CharacterPartPresetError("CHARACTER_PRESET_NAME", "프리셋 이름과 식별자가 필요해요.");
  }
  const parts = [...new Set(input.parts)].filter((id) => characterPresetPartById(id));
  if (parts.length === 0) throw new CharacterPartPresetError("CHARACTER_PRESET_PARTS", "담을 파츠를 하나 이상 골라 주세요.");
  const slots: CharacterPartPresetSlotGroup[] = [];
  const controls: Record<string, number> = {};
  const colors: Record<string, string | null> = {};
  for (const id of parts) {
    const slot = characterPresetPartById(id)?.slot;
    if (!slot) continue;
    const selections = characterPresetSlotSelections(input.document, slot);
    if (selections.length > 0) slots.push(Object.freeze({ slot, selections: Object.freeze(selections) }));
    Object.assign(controls, characterPresetSlotControls(input.document, slot));
    Object.assign(colors, characterPresetSlotColors(input.document, slot));
  }
  const ink = input.ink && input.ink.strokes.length > 0 ? input.ink : undefined;
  if (slots.length === 0 && Object.keys(controls).length === 0 && Object.keys(colors).length === 0 && !ink) {
    throw new CharacterPartPresetError("CHARACTER_PRESET_EMPTY", "고른 파츠에 담을 선택이나 펜선이 없어요.");
  }
  const thumbnail = typeof input.thumbnail === "string" && isPresetThumbnail(input.thumbnail) ? input.thumbnail : undefined;
  const payload: CharacterPartPresetPayload = Object.freeze({
    parts: Object.freeze(parts),
    ...(slots.length > 0 ? { slots: Object.freeze(slots) } : {}),
    ...(Object.keys(controls).length > 0 ? { controls: Object.freeze(controls) } : {}),
    ...(Object.keys(colors).length > 0 ? { colors: Object.freeze(colors) } : {}),
    ...(ink ? { ink } : {}),
  });
  return presetEnvelope({ ...input, presetId, name, kind: "bundle", thumbnail }, payload, input.now ?? new Date().toISOString());
}

/** 레시피(슬롯 · 세부 조절 · 색 · 표정 · 포즈 · 카메라)를 바꾸는 내용이 있는지. 펜선만 담은 묶음은 false. */
export function characterPartPresetHasRecipe(preset: Pick<CharacterPartPreset, "payload">): boolean {
  const { payload } = preset;
  return Boolean(payload.slot || (payload.selections?.length ?? 0) > 0 || (payload.slots?.length ?? 0) > 0
    || payload.handPose || Object.keys(payload.controls ?? {}).length > 0 || Object.keys(payload.colors ?? {}).length > 0
    || payload.expression !== undefined || payload.pose !== undefined || payload.cameraShotId !== undefined);
}

/** 펜선 블록에 획이 있는지. */
export function characterPartPresetHasInk(preset: Pick<CharacterPartPreset, "payload">): boolean {
  return (preset.payload.ink?.strokes.length ?? 0) > 0;
}

function validateSelection(value: unknown): value is CharacterSlotSelectionV2 {
  return isRecord(value)
    && isString(value.entryId)
    && isString(value.entryVersion)
    && isString(value.providerId)
    && isString(value.catalogRevision)
    && (value.overrides === undefined || (isRecord(value.overrides)
      && Object.values(value.overrides).every((item) => typeof item === "string" || typeof item === "boolean" || isFiniteNumber(item))));
}

const SLOT_KIND_SET: ReadonlySet<string> = new Set(CHARACTER_SLOT_KINDS);

function isSlotKind(value: unknown): value is CharacterSlotKind {
  return typeof value === "string" && SLOT_KIND_SET.has(value);
}

function isTuple(value: unknown, length: number): value is readonly number[] {
  return Array.isArray(value) && value.length === length && value.every(isFiniteNumber);
}

function isPresetExpression(value: unknown): value is CharacterDocumentV2["expression"] {
  return isRecord(value)
    && (value.activeEntryId === null || (typeof value.activeEntryId === "string" && value.activeEntryId.length <= 256))
    && isRecord(value.weights)
    && Object.entries(value.weights).every(([key, weight]) => isString(key, 128) && isFiniteNumber(weight) && weight >= 0 && weight <= 1);
}

function isPresetPose(value: unknown): value is CharacterDocumentV2["pose"] {
  if (!isRecord(value)) return false;
  if (value.activeEntryId !== null && (typeof value.activeEntryId !== "string" || value.activeEntryId.length > 256)) return false;
  if (!isRecord(value.root) || !isTuple(value.root.position, 3) || !isTuple(value.root.rotation, 4)) return false;
  if (!isRecord(value.bones) || !Object.entries(value.bones).every(([bone, q]) => isString(bone, 128) && isTuple(q, 4))) return false;
  if (!isRecord(value.fingers) || !Object.entries(value.fingers).every(([bone, q]) => isString(bone, 128) && isTuple(q, 4))) return false;
  return [null, "preset", "manual", "photo", "webcam"].includes(value.source as null | string);
}

function isPresetThumbnail(value: unknown): value is string {
  return typeof value === "string" && value.length <= CHARACTER_PART_PRESET_THUMBNAIL_MAX_CHARS && THUMBNAIL_PREFIX.test(value);
}

/** 형식 2 에서 더한 필드(묶음 파츠 · 슬롯 묶음 · 펜선 · 썸네일)를 검사한다. */
function validFormatTwoFields(value: Record<string, unknown>, payload: Record<string, unknown>): boolean {
  if (payload.parts !== undefined && (!Array.isArray(payload.parts) || payload.parts.length > 32
    || !payload.parts.every((item) => isString(item, 40)))) return false;
  if (payload.slots !== undefined && (!Array.isArray(payload.slots) || payload.slots.length > 16
    || !payload.slots.every((group) => isRecord(group) && isSlotKind(group.slot) && Array.isArray(group.selections)
      && group.selections.length <= 32 && group.selections.every(validateSelection)))) return false;
  if (payload.ink !== undefined) {
    try {
      parseCharacterPartPresetInk(payload.ink);
    } catch {
      return false;
    }
  }
  return value.thumbnail === undefined || isPresetThumbnail(value.thumbnail);
}

/** 형식 1 · 2 프리셋인지 검사한다. 형식 1 에는 형식 2 필드가 있으면 안 된다. */
export function isCharacterPartPreset(value: unknown): value is CharacterPartPreset {
  if (!isRecord(value) || (value.schemaVersion !== CHARACTER_PART_PRESET_VERSION && value.schemaVersion !== CHARACTER_PART_PRESET_LEGACY_VERSION)) return false;
  if (!isString(value.presetId, 128) || !Number.isSafeInteger(value.version) || Number(value.version) < 1) return false;
  if (!PRESET_KINDS.includes(String(value.kind))) return false;
  if (!isString(value.name, 60) || typeof value.description !== "string" || value.description.length > 240) return false;
  if (!isRecord(value.sourceModel) || !isString(value.sourceModel.assetId) || !isString(value.sourceModel.assetVersion)) return false;
  if (value.sourceModel.topologyFamily !== null && !isString(value.sourceModel.topologyFamily)) return false;
  if (!isRecord(value.payload)) return false;
  if (value.payload.slot !== undefined && !isSlotKind(value.payload.slot)) return false;
  if (value.payload.selections !== undefined && (!Array.isArray(value.payload.selections) || !value.payload.selections.every(validateSelection))) return false;
  if (value.payload.handPose !== undefined && (value.payload.slot !== "hand-pose"
    || value.payload.selections !== undefined || !isRecord(value.payload.handPose)
    || !Object.entries(value.payload.handPose).every(([side, selection]) => (side === "left" || side === "right") && validateSelection(selection)))) return false;
  if (value.payload.controls !== undefined && (!isRecord(value.payload.controls) || !Object.values(value.payload.controls).every(isFiniteNumber))) return false;
  if (value.payload.colors !== undefined && (!isRecord(value.payload.colors) || !Object.values(value.payload.colors).every((item) => item === null || typeof item === "string"))) return false;
  if (value.payload.expression !== undefined && !isPresetExpression(value.payload.expression)) return false;
  if (value.payload.pose !== undefined && !isPresetPose(value.payload.pose)) return false;
  if (value.payload.cameraShotId !== undefined && value.payload.cameraShotId !== null && !isString(value.payload.cameraShotId, 256)) return false;
  const formatTwo = value.payload.parts !== undefined || value.payload.slots !== undefined || value.payload.ink !== undefined
    || value.thumbnail !== undefined || value.kind === "bundle";
  if (formatTwo && value.schemaVersion !== CHARACTER_PART_PRESET_VERSION) return false;
  if (!validFormatTwoFields(value, value.payload)) return false;
  if (!isRecord(value.compatibility) || !Array.isArray(value.compatibility.topologyFamilies) || !Array.isArray(value.compatibility.requiredCapabilities)) return false;
  if (!value.compatibility.topologyFamilies.every((item) => isString(item, 128))
    || !value.compatibility.requiredCapabilities.every((item) => isString(item, 128))) return false;
  if (typeof value.compatibility.allowPartial !== "boolean") return false;
  if (!Array.isArray(value.tags) || value.tags.length > 32 || !value.tags.every((item) => isString(item, 40))) return false;
  if (!CHARACTER_PRESET_SCOPES.some((scope) => scope === value.scope)) return false;
  return isString(value.createdAt) && isString(value.updatedAt);
}

function normalizeParsedPreset(preset: CharacterPartPreset): CharacterPartPreset {
  if (preset.payload.ink === undefined) return preset;
  const ink = parseCharacterPartPresetInk(preset.payload.ink);
  return Object.freeze({
    ...preset,
    payload: Object.freeze({ ...preset.payload, ink }),
  });
}

/** 형식 1 → 2. 형식 1 에는 없던 필드는 모두 선택 필드라 값은 그대로 두고 형식 번호만 올린다. */
export function migrateCharacterPartPreset(preset: CharacterPartPreset): CharacterPartPreset {
  return preset.schemaVersion === CHARACTER_PART_PRESET_VERSION
    ? preset
    : Object.freeze({ ...preset, schemaVersion: CHARACTER_PART_PRESET_VERSION });
}

/** 검증한 뒤 형식 2 로 올려 돌려준다. 라이브러리 저장소 · 가져오기가 쓴다. */
export function parseCharacterPartPreset(value: unknown): CharacterPartPreset {
  if (!isCharacterPartPreset(value)) {
    throw new CharacterPartPresetError("CHARACTER_PRESET_INVALID", "캐릭터 프리셋 형식이 올바르지 않아요.");
  }
  return migrateCharacterPartPreset(normalizeParsedPreset(value));
}

/** @deprecated 호환 이름이다. `isCharacterPartPreset` 과 같다. */
export const isCharacterPartPresetV1 = isCharacterPartPreset;

/**
 * @deprecated 호환 이름이다. 검증만 하고 값을 바꾸지 않는다(프로젝트 파일은 저장된 형식 그대로 옮긴다).
 * 라이브러리에 들일 때는 `parseCharacterPartPreset` 을 쓴다.
 */
export function parseCharacterPartPresetV1(value: unknown): CharacterPartPreset {
  if (!isCharacterPartPreset(value)) {
    throw new CharacterPartPresetError("CHARACTER_PRESET_INVALID", "캐릭터 프리셋 형식이 올바르지 않아요.");
  }
  return normalizeParsedPreset(value);
}

function compatibilityMismatch(
  preset: CharacterPartPreset,
  document: CharacterDocumentV2,
): { readonly path: string; readonly reason: string } | null {
  const families = preset.compatibility.topologyFamilies;
  if (families.length > 0 && (!document.model.topologyFamily || !families.includes(document.model.topologyFamily))) {
    return { path: "model.topologyFamily", reason: "대상 캐릭터 계열과 호환되지 않아요." };
  }
  const required = preset.compatibility.requiredCapabilities;
  if (required.length > 0) {
    const supported = new Set(document.compatibility.supported);
    if (required.some((capability) => !supported.has(capability))) {
      return { path: "compatibility.supported", reason: "대상 캐릭터가 필요한 기능을 모두 지원하지 않아요." };
    }
  }
  return null;
}

/** 단일 슬롯(`slot` · `selections`)과 묶음(`slots`)을 같은 슬롯 묶음 목록으로 본다. */
export function characterPartPresetSlotGroups(payload: CharacterPartPresetPayload): readonly CharacterPartPresetSlotGroup[] {
  if (payload.slots) return payload.slots;
  return payload.slot ? [{ slot: payload.slot, selections: payload.selections ?? [] }] : [];
}

export function applyCharacterPartPreset(
  document: CharacterDocumentV2,
  presetInput: CharacterPartPreset,
): ApplyCharacterPartPresetResult {
  const preset = parseCharacterPartPresetV1(presetInput);
  const skipped: { path: string; reason: string }[] = [];
  const mismatch = compatibilityMismatch(preset, document);
  if (mismatch && !preset.compatibility.allowPartial) {
    return Object.freeze({
      ok: false,
      document,
      applied: Object.freeze([]),
      skipped: Object.freeze([mismatch]),
    });
  }

  const applied: string[] = [];
  let recipe = document.recipe;
  for (const { slot, selections } of characterPartPresetSlotGroups(preset.payload)) {
    if (slot === "accessory") {
      recipe = { ...recipe, accessories: selections.map(cloneSelection) };
      applied.push("recipe.accessories");
    } else if (slot === "hand-pose") {
      // Old v1 arrays carried no side information and retain their original both-hands meaning.
      const first = selections[0];
      const handPose = preset.payload.handPose ?? (first ? { left: first, right: first } : {});
      if (Object.keys(handPose).length > 0) {
        recipe = { ...recipe, handPose: { ...recipe.handPose, ...cloneHandPose(handPose) } };
        applied.push("recipe.handPose");
      } else {
        skipped.push({ path: "recipe.handPose", reason: "저장된 손 포즈가 없어요." });
      }
    } else {
      const first = selections[0];
      if (first) {
        recipe = { ...recipe, slots: { ...recipe.slots, [slot]: cloneSelection(first) } };
        applied.push(`recipe.slots.${slot}`);
      } else {
        skipped.push({ path: `recipe.slots.${slot}`, reason: "저장된 파츠 선택이 없어요." });
      }
    }
  }

  const customControls = { ...document.customControls };
  for (const [key, value] of Object.entries(preset.payload.controls ?? {})) {
    if (!Number.isFinite(value)) {
      skipped.push({ path: `customControls.${key}`, reason: "유효하지 않은 수치예요." });
      continue;
    }
    customControls[key] = value;
    applied.push(`customControls.${key}`);
  }

  const colors = { ...document.colors } as Record<string, string | null>;
  for (const [key, value] of Object.entries(preset.payload.colors ?? {})) {
    if (!(key in colors)) {
      skipped.push({ path: `colors.${key}`, reason: "대상 문서에 없는 색상 채널이에요." });
      continue;
    }
    colors[key] = value;
    applied.push(`colors.${key}`);
  }

  if (preset.payload.expression !== undefined) applied.push("expression");
  if (preset.payload.pose !== undefined) applied.push("pose");
  if (preset.payload.cameraShotId !== undefined) applied.push("camera.activeShotId");

  const next: CharacterDocumentV2 = Object.freeze({
    ...document,
    recipe: Object.freeze(recipe),
    customControls: Object.freeze(customControls),
    colors: Object.freeze(colors) as unknown as CharacterDocumentV2["colors"],
    expression: preset.payload.expression ?? document.expression,
    pose: preset.payload.pose ?? document.pose,
    camera: preset.payload.cameraShotId !== undefined
      ? { ...document.camera, activeShotId: preset.payload.cameraShotId }
      : document.camera,
    revision: document.revision + 1,
    updatedAt: new Date().toISOString(),
  });

  return Object.freeze({
    ok: applied.length > 0,
    document: next,
    applied: Object.freeze([...new Set(applied)].sort(compareCodeUnitStrings)),
    skipped: Object.freeze(skipped),
  });
}
