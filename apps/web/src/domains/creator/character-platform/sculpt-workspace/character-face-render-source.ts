/**
 * 얼굴 파츠 카드 실제 렌더(G11)가 읽는 "지금 셰이퍼에 떠 있는 모델과 커밋된 얼굴".
 *
 * 셰이퍼 작업실이 브리지(`CharacterFaceRenderSourceBridge`)로 라이브 VRM · 모델 키 · 능력 프로필 · 커밋된 스냅숏 ·
 * 레시피를 올리고, 카드 훅과 지연 로드되는 렌더러가 읽는다. 라이브 VRM 은 렌더러가 머리 복제본을 만들 때 읽기만
 * 한다. three.js 를 가져오지 않는 가벼운 저장소라 카드 모듈이 정적으로 가져와도 번들이 무거워지지 않는다.
 */
import { useLayoutEffect, useSyncExternalStore } from "react";

import type { CharacterFaceRenderInputs } from "./character-face-render-plan";
import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { VRM } from "@pixiv/three-vrm";

/** 라이브 얼굴형 배율을 읽는 창(`StudioVrmAvatarForgeFaceController.getSnapshot`). */
export interface CharacterFaceControllerReader {
  getSnapshot(): { readonly status: string; readonly scale: readonly [number, number, number] | null };
}

export interface CharacterFaceRenderSource extends CharacterFaceRenderInputs {
  readonly vrm: VRM;
  readonly faceController: CharacterFaceControllerReader | null;
}

interface StoreState {
  readonly source: CharacterFaceRenderSource | null;
  readonly signature: string;
  /** 렌더러가 라이브 재질(아트 스타일 · 피부색 등)의 변화를 알아채면 올린다. 보이는 카드가 다시 요청한다. */
  readonly styleRevision: number;
}

const listeners = new Set<() => void>();
let state: StoreState = Object.freeze({ source: null, signature: "", styleRevision: 0 });
const vrmSerials = new WeakMap<object, number>();
let nextVrmSerial = 1;

function emit(next: StoreState): void {
  state = Object.freeze(next);
  for (const listener of listeners) listener();
}

export function subscribeCharacterFaceRenderSource(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readCharacterFaceRenderSource(): CharacterFaceRenderSource | null {
  return state.source;
}

function readStyleRevision(): number {
  return state.styleRevision;
}

function readSource(): CharacterFaceRenderSource | null {
  return state.source;
}

export function useCharacterFaceRenderSource(): CharacterFaceRenderSource | null {
  return useSyncExternalStore(subscribeCharacterFaceRenderSource, readSource, readSource);
}

export function useCharacterFaceRenderStyleRevision(): number {
  return useSyncExternalStore(subscribeCharacterFaceRenderSource, readStyleRevision, readStyleRevision);
}

export function bumpCharacterFaceRenderStyleRevision(): void {
  emit({ ...state, styleRevision: state.styleRevision + 1 });
}

/** 같은 modelId 를 다시 불러와도 다른 VRM 객체면 다른 키(복제본 · 캐시가 섞이지 않게). */
function characterFaceRenderModelKey(vrm: object, modelId: string | null, rigRevision: number): string {
  let serial = vrmSerials.get(vrm);
  if (serial === undefined) {
    serial = nextVrmSerial;
    nextVrmSerial += 1;
    vrmSerials.set(vrm, serial);
  }
  return `${modelId ?? "model"}#${serial}#${rigRevision}`;
}

/** 카드 렌더 결과를 바꾸는 값만 담은 서명. 같으면 다시 올리지 않아 카드가 헛되이 다시 그려지지 않는다. */
function sourceSignature(source: CharacterFaceRenderSource | null): string {
  if (!source) return "";
  const { snapshot, recipe, profile } = source;
  return JSON.stringify([
    source.modelKey, snapshot.forgeFace, snapshot.semanticMorphs, snapshot.irisColor, snapshot.handSide,
    recipe.slots.mouth, profile.status, profile.semanticMorphs, profile.expressions, profile.irisTintable, profile.propsReady,
  ]);
}

/** 셰이퍼가 지금 상태를 올린다. null 은 셰이퍼가 닫혔거나 모델이 없다는 뜻이다(렌더러는 복제본을 버린다). */
export function publishCharacterFaceRenderSource(source: CharacterFaceRenderSource | null): void {
  const signature = sourceSignature(source);
  if (signature === state.signature && (source?.vrm ?? null) === (state.source?.vrm ?? null)
    && (source?.faceController ?? null) === (state.source?.faceController ?? null)) return;
  emit({ ...state, source, signature });
}

function readFaceController(value: unknown): CharacterFaceControllerReader | null {
  const candidate = value as Partial<CharacterFaceControllerReader> | null | undefined;
  return candidate && typeof candidate.getSnapshot === "function" ? (candidate as CharacterFaceControllerReader) : null;
}

/**
 * 셰이퍼 작업실이 커밋된 얼굴 상태를 카드 렌더로 올리는 브리지. 비교(누르는 동안 처음 상태) 중에는 올리지 않아
 * 보이는 카드가 처음 상태로 다시 그려지지 않는다. 사라지면(닫기 · 고급 편집) 비운다.
 */
export function CharacterFaceRenderSourceBridge({ h, binding }: {
  readonly h: StudioVrmPoserHost;
  readonly binding: CharacterShaperBinding;
}): null {
  const vrm = (h.vrm ?? null) as VRM | null;
  const ready = h.status === "ready";
  const modelId = typeof h.activeModelId === "string" ? h.activeModelId : null;
  const rigRevision = typeof h.proportionRigRevision === "number" ? h.proportionRigRevision : 0;
  const faceController = readFaceController(h.avatarForgeFaceController);
  const { profile, snapshot, recipe, compareActive } = binding;

  useLayoutEffect(() => {
    if (compareActive) return;
    if (!vrm || !ready) {
      publishCharacterFaceRenderSource(null);
      return;
    }
    publishCharacterFaceRenderSource({
      vrm,
      modelKey: characterFaceRenderModelKey(vrm, modelId, rigRevision),
      faceController,
      profile,
      snapshot,
      recipe,
    });
  }, [compareActive, faceController, modelId, profile, ready, recipe, rigRevision, snapshot, vrm]);

  useLayoutEffect(() => () => publishCharacterFaceRenderSource(null), []);
  return null;
}
