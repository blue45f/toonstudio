/**
 * 얼굴 파츠 카드 실제 렌더 썸네일(G11)의 데이터 쪽 — 카드 한 장이 그릴 얼굴 상태와 캐시 키를 three.js 없이 정한다.
 *
 * 기준은 "지금 커밋된 얼굴에서 그 슬롯만 바꾼 상태"다.
 *  - 카드 슬롯이 가진 값(얼굴형 배율 · 그 슬롯의 시맨틱 모프 · 홍채 색 · 입 표정 하한)은 중립으로 비우고, 셰이퍼가
 *    확정할 때와 같은 계획(`planCharacterSlotApply`)의 단계를 바인딩과 같은 병합 규칙으로 얹는다.
 *  - 다른 얼굴 슬롯(identity 그룹: 얼굴형 · 눈 · 눈동자 · 코 · 입 · 귀)의 현재 선택은 그대로 둔다. 입 슬롯의 표정
 *    하한도 입의 일부라 유지한다. 표정 · 포즈 같은 연출 슬롯은 중립으로 둬 카드끼리 같은 조건에서 비교된다.
 *  - 소품 단계(엘프 · 동물 귀)는 머리 복제본에 붙일 수 없어 그 카드는 도해를 유지한다.
 * 캐시 키 = (모델 키, 카드 id, 적용 값 해시, 기준 얼굴 상태 해시). 스타일 해시는 렌더러가 재질을 읽어 덧붙인다.
 */
import {
  DEFAULT_AVATAR_FORGE_STATE,
  createAvatarForgeState,
  sanitizeAvatarForgeState,
  setAvatarForgeSemanticFaceMorph,
  type AvatarForgeFaceParams,
  type AvatarForgeSemanticFaceMorphId,
  type AvatarForgeSemanticFaceMorphState,
  type AvatarForgeState,
} from "../../vrm/studio-vrm-avatar-forge";

import { planCharacterSlotApply } from "./character-sculpt-apply-plan";
import { findCharacterSlotEntry } from "./character-sculpt-catalog";

import type {
  CharacterApplyStep,
  CharacterCapabilityProfile,
  CharacterHostSnapshot,
  CharacterRecipe,
  CharacterSlotEntry,
} from "./character-sculpt-contract";

const CHARACTER_FACE_RENDER_KINDS = ["face-shape", "eyes", "irises", "nose", "mouth", "ears", "expression"] as const;
export type CharacterFaceRenderKind = (typeof CHARACTER_FACE_RENDER_KINDS)[number];

/** 카드 렌더가 머리 복제본에 거는 얼굴 상태 전체. */
export interface CharacterFaceRenderState {
  readonly face: AvatarForgeFaceParams;
  readonly semanticMorphs: AvatarForgeSemanticFaceMorphState;
  readonly irisColor: string | null;
  /** VRM 표정 이름 → 가중치(입 슬롯의 표정 하한). */
  readonly expressionWeights: Readonly<Record<string, number>>;
}

/** 렌더러가 받는 요청. `key` 는 three.js 없이 계산한 캐시 키 앞부분이다. */
export interface CharacterFaceRenderRequest {
  readonly kind: CharacterFaceRenderKind;
  readonly entryId: string;
  readonly modelKey: string;
  /** 카드 슬롯만 중립으로 비운 기준 상태(크롭은 이 상태의 머리로 잡는다). */
  readonly base: CharacterFaceRenderState;
  /** 카드가 그리는 상태 = 기준 + 카드 적용 단계. */
  readonly state: CharacterFaceRenderState;
  readonly key: string;
}

/** 카드 렌더가 읽는 셰이퍼 상태(바인딩이 커밋한 값). */
export interface CharacterFaceRenderInputs {
  readonly modelKey: string;
  readonly profile: CharacterCapabilityProfile;
  readonly snapshot: CharacterHostSnapshot;
  readonly recipe: CharacterRecipe;
}

type CharacterFaceRenderPlan =
  | { readonly renderable: true; readonly request: CharacterFaceRenderRequest }
  | { readonly renderable: false; readonly reason: string | null };

/** 지원하지 않는 모델이면 얼굴 카드는 모두 도해와 기존 불가 사유를 유지한다(카드 배지가 사유를 보여 준다). */
export const CHARACTER_FACE_RENDER_UNSUPPORTED_MODEL =
  "이 모델에서는 얼굴 조형(셰이프키 · 얼굴 메시)을 찾지 못해 얼굴 카드를 도해로 보여 줘요.";
/** 엘프 · 동물 귀는 장면의 소품 부착이 그려서 머리 복제본에는 같은 함수로 붙일 수 없다. */
export const CHARACTER_FACE_RENDER_PROP_EARS =
  "소품 귀는 3D 화면에서 소품으로 붙어서 카드에서는 도해로 보여 줘요.";

const NOT_RENDERABLE: CharacterFaceRenderPlan = Object.freeze({ renderable: false, reason: null });

/** 슬롯이 가진 시맨틱 모프 id. 적용 계획의 슬롯 초기화와 같은 묶음이다. */
const SLOT_MORPH_IDS: Readonly<Record<CharacterFaceRenderKind, readonly AvatarForgeSemanticFaceMorphId[]>> = Object.freeze({
  "face-shape": [],
  eyes: ["eyeSize", "eyeSpacing", "eyeTilt"],
  irises: ["irisSize"],
  nose: ["noseHeight", "noseWidth"],
  mouth: ["mouthWidth", "lipFullness"],
  ears: ["earSize"],
  expression: [],
});

const HEX_COLOR = /^#[0-9a-f]{6}$/iu;

function isCharacterFaceRenderKind(value: string): value is CharacterFaceRenderKind {
  return (CHARACTER_FACE_RENDER_KINDS as readonly string[]).includes(value);
}

/** 카드가 얼굴 렌더 대상인 종류면 그 종류, 아니면 null. 미리보기 종류와 슬롯이 같아야 한다. */
function characterFaceRenderKind(entry: CharacterSlotEntry): CharacterFaceRenderKind | null {
  const kind = entry.preview.kind;
  return isCharacterFaceRenderKind(kind) && entry.slot === kind ? kind : null;
}

/** 모델 단위 지원 여부. 시맨틱 모프 프로필이 하나도 없으면 얼굴 카드는 모두 도해로 폴백한다(표정 카드는 표정 지원으로 판정). */
function characterFaceRenderModelSupported(
  profile: CharacterCapabilityProfile,
  kind: CharacterFaceRenderKind,
): boolean {
  if (profile.status !== "ready") return false;
  if (kind === "expression") return profile.expressions.length > 0;
  return Object.values(profile.semanticMorphs).some((provider) => provider !== null);
}

function normalizeHex(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  return HEX_COLOR.test(trimmed) ? trimmed : null;
}

function forgeOf(face: AvatarForgeFaceParams, morphs: AvatarForgeSemanticFaceMorphState): AvatarForgeState {
  return sanitizeAvatarForgeState({ ...createAvatarForgeState(), face: { ...face }, semanticFaceMorphs: { ...morphs } });
}

/** 커밋된 입 카드의 표정 하한(모델에 있는 표정만, 확정 계획과 같은 거르기). */
function committedMouthFloor(inputs: CharacterFaceRenderInputs): Readonly<Record<string, number>> {
  const mouthId = inputs.recipe.slots.mouth;
  const entry = mouthId ? findCharacterSlotEntry(mouthId) : null;
  if (!entry || entry.apply.kind !== "mouth") return {};
  const present = new Set(inputs.profile.expressions);
  const floor: Record<string, number> = {};
  for (const [name, value] of Object.entries(entry.apply.expressionFloor)) {
    if (!present.has(name) || !Number.isFinite(value) || value <= 0) continue;
    floor[name] = Math.min(1, value);
  }
  return floor;
}

/** 카드 슬롯만 중립으로 비운 기준 얼굴 상태. 다른 슬롯은 커밋된 값 그대로다. */
export function characterFaceRenderBaseState(
  kind: CharacterFaceRenderKind,
  inputs: CharacterFaceRenderInputs,
): CharacterFaceRenderState {
  const { snapshot } = inputs;
  const face = kind === "face-shape" ? DEFAULT_AVATAR_FORGE_STATE.face : snapshot.forgeFace;
  const morphs: Record<string, number> = { ...snapshot.semanticMorphs };
  for (const id of SLOT_MORPH_IDS[kind]) delete morphs[id];
  const forge = forgeOf(face, morphs);
  return Object.freeze({
    face: Object.freeze({ ...forge.face }),
    semanticMorphs: Object.freeze({ ...(forge.semanticFaceMorphs ?? {}) }),
    irisColor: kind === "irises" ? null : normalizeHex(snapshot.irisColor),
    expressionWeights: Object.freeze(kind === "mouth" || kind === "expression" ? {} : { ...committedMouthFloor(inputs) }),
  });
}

/** 확정 단계 가운데 머리 복제본이 그리는 것만(소품 단계는 복제본에 닿지 않는다). */
function faceSteps(steps: readonly CharacterApplyStep[]): CharacterApplyStep[] {
  return steps.filter((step) => step.kind === "forge-face" || step.kind === "semantic-morph"
    || step.kind === "iris-color" || step.kind === "expression-floor");
}

/** `useCharacterShaperBinding` 의 단계 실행과 같은 병합 규칙으로 얼굴 단계를 기준 상태에 얹는다. */
function applyCharacterFaceRenderSteps(
  base: CharacterFaceRenderState,
  steps: readonly CharacterApplyStep[],
): CharacterFaceRenderState {
  let forge = forgeOf(base.face, base.semanticMorphs);
  let irisColor = base.irisColor;
  const weights: Record<string, number> = { ...base.expressionWeights };
  for (const step of steps) {
    switch (step.kind) {
      case "forge-face":
        forge = sanitizeAvatarForgeState({ ...forge, presetId: undefined, face: { ...forge.face, ...step.face } });
        break;
      case "semantic-morph":
        for (const [id, value] of Object.entries(step.morphs)) {
          if (typeof value !== "number") continue;
          forge = setAvatarForgeSemanticFaceMorph(forge, id as AvatarForgeSemanticFaceMorphId, value);
        }
        break;
      case "iris-color":
        irisColor = normalizeHex(step.color);
        break;
      case "expression-floor":
        for (const [name, value] of Object.entries(step.weights)) weights[name] = Math.max(weights[name] ?? 0, value);
        break;
      default:
        break;
    }
  }
  return Object.freeze({
    face: Object.freeze({ ...forge.face }),
    semanticMorphs: Object.freeze({ ...(forge.semanticFaceMorphs ?? {}) }),
    irisColor,
    expressionWeights: Object.freeze(weights),
  });
}

function stableValue(value: unknown): unknown {
  if (typeof value === "number") return Number.isFinite(value) ? Math.round(value * 10_000) / 10_000 : 0;
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue((value as Record<string, unknown>)[key])]));
  }
  return value ?? null;
}

/** 값이 같으면 같은 짧은 해시(키 순서 · 부동소수 잔차 무시, FNV-1a 32비트). */
export function characterFaceRenderHash(value: unknown): string {
  const text = JSON.stringify(stableValue(value));
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** 캐시 키 앞부분(모델 · 카드 · 적용 값 · 기준 얼굴). 렌더러가 스타일 해시를 덧붙인다. */
function characterFaceRenderKey(
  modelKey: string,
  entryId: string,
  appliedSteps: readonly CharacterApplyStep[],
  base: CharacterFaceRenderState,
): string {
  return [modelKey, entryId, characterFaceRenderHash(appliedSteps), characterFaceRenderHash(base)].join("|");
}

/**
 * 카드 한 장의 렌더 계획. 얼굴 카드가 아니거나, 모델이 얼굴 조형을 지원하지 않거나, 이 모델에서 카드가 불가면
 * 렌더하지 않는다(도해 + 기존 불가 사유). 소품 귀 카드는 사유와 함께 도해를 유지한다.
 */
export function resolveCharacterFaceRenderPlan(
  entry: CharacterSlotEntry,
  inputs: CharacterFaceRenderInputs | null,
): CharacterFaceRenderPlan {
  const kind = characterFaceRenderKind(entry);
  if (!kind || !inputs) return NOT_RENDERABLE;
  if (!characterFaceRenderModelSupported(inputs.profile, kind)) {
    return inputs.profile.status === "ready"
      ? { renderable: false, reason: CHARACTER_FACE_RENDER_UNSUPPORTED_MODEL }
      : NOT_RENDERABLE;
  }
  const apply = entry.apply;
  if (apply.kind === "ears" && apply.propId) return { renderable: false, reason: CHARACTER_FACE_RENDER_PROP_EARS };
  if (apply.kind !== "forge-face" && apply.kind !== "semantic-morph" && apply.kind !== "iris"
    && apply.kind !== "mouth" && apply.kind !== "ears" && apply.kind !== "expression") return NOT_RENDERABLE;
  const plan = planCharacterSlotApply(entry, inputs.profile, { snapshot: inputs.snapshot, handSide: inputs.snapshot.handSide });
  if (plan.availability.status === "unavailable") return NOT_RENDERABLE;
  const applied = apply.kind === "expression" && entry.preview.kind === "expression"
    ? (() => {
        const present = new Set(inputs.profile.expressions);
        const weights: Record<string, number> = {};
        for (const [name, value] of Object.entries(entry.preview.weights)) {
          if (present.has(name) && Number.isFinite(value) && value > 0) weights[name] = Math.min(1, value);
        }
        return [{ kind: "expression-floor" as const, weights }];
      })()
    : faceSteps(plan.steps);
  const base = characterFaceRenderBaseState(kind, inputs);
  const state = applyCharacterFaceRenderSteps(base, applied);
  return {
    renderable: true,
    request: Object.freeze({
      kind,
      entryId: entry.id,
      modelKey: inputs.modelKey,
      base,
      state,
      key: characterFaceRenderKey(inputs.modelKey, entry.id, applied, base),
    }),
  };
}
