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
  /** 같은 리그의 마지막 사진은 유지하되, 적용 중인 모델로는 새 사진을 찍지 않는다. */
  readonly suspended?: boolean;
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
    source.modelKey, Boolean(source.suspended), snapshot.forgeFace, snapshot.semanticMorphs, snapshot.irisColor, snapshot.handSide,
    recipe.slots.mouth, profile.modelId, profile.status, profile.semanticMorphs, profile.expressions, profile.irisTintable, profile.propsReady,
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

/** 원고 복원과 파츠별 적용이 끝난 뒤에만 카드가 라이브 모델을 읽도록 한다. */
export function CharacterFaceRenderSourceBridge({ h, binding, hydrated, hostRuntime }: {
  readonly h: StudioVrmPoserHost;
  readonly binding: Pick<CharacterShaperBinding, "profile" | "snapshot" | "recipe" | "compareActive">;
  readonly hydrated: boolean;
  readonly hostRuntime: { readonly pending: boolean; readonly error: string | null };
}): null {
  const vrm = (h.vrm ?? null) as VRM | null;
  const ready = h.status === "ready" && !hostRuntime.error;
  const modelId = typeof h.activeModelId === "string" ? h.activeModelId : null;
  const rigRevision = typeof h.proportionRigRevision === "number" ? h.proportionRigRevision : 0;
  const faceController = readFaceController(h.avatarForgeFaceController);
  const { profile, snapshot, recipe, compareActive } = binding;
  const suspended = ready && (!hydrated || compareActive || hostRuntime.pending);

  useLayoutEffect(() => {
    if (!vrm || !ready) {
      publishCharacterFaceRenderSource(null);
      return;
    }
    const modelKey = characterFaceRenderModelKey(vrm, modelId, rigRevision);
    if (suspended) {
      // 중간 스냅숏은 넘기지 않는다. 모델·리그가 같을 때만 직전 복제본과 사진을 남긴다.
      const previous = readCharacterFaceRenderSource();
      if (previous?.modelKey !== modelKey) publishCharacterFaceRenderSource(null);
      else if (!previous.suspended) publishCharacterFaceRenderSource({ ...previous, suspended: true });
      return;
    }
    publishCharacterFaceRenderSource({
      vrm,
      modelKey,
      faceController,
      profile,
      snapshot,
      recipe,
    });
  }, [faceController, modelId, profile, ready, recipe, rigRevision, snapshot, suspended, vrm]);

  useLayoutEffect(() => () => publishCharacterFaceRenderSource(null), []);
  return null;
}
