/**
 * 헤어 카드 실제 렌더 썸네일(A-07)의 데이터 쪽: 카드가 그릴 헤어 파라미터, 렌더 캐시 키, 렌더 URL 훅.
 *
 * 카드가 그리는 헤어 = 지금 헤어의 색(기본·끝·그림자·하이라이트·그라데이션) + 그 카드의 스타일
 * 레시피(형태). 선택된 카드는 지금 헤어 그대로다. 두상은 셰이퍼가 마지막으로 잰 모델 두상이다.
 * three.js 렌더러(`character-shaper-hair-thumbnail.ts`)는 처음 필요할 때만 지연 로드한다.
 */
import { createContext, useContext, useEffect, useMemo, useState, type RefObject } from "react";

import {
  AVATAR_FORGE_VERSION,
  createAvatarForgeState,
  sanitizeAvatarForgeState,
  type AvatarForgeHairParams,
} from "../../vrm/studio-vrm-avatar-forge";
import { mergeAvatarForgeHair } from "../../vrm/studio-vrm-hair-sections";
import { useStudioVrmHairPreviewSource } from "../../vrm/studio-vrm-hair-preview-source";
import { buildStudioVrmHairGeometryIdentity } from "../../vrm/studio-vrm-hair-transition";

import { CHARACTER_SLOT_CATALOG } from "./character-sculpt-catalog";
import { resolveHairCommitPatch } from "./character-sculpt-custom-quality";

import { useCharacterElementVisible } from "./useCharacterElementVisible";

import type { CharacterHairView } from "./character-hair-sheets";
import type { CharacterOriginalHairColors, CharacterSlotPreviewSpec } from "./character-sculpt-contract";
import type { StudioVrmHeadFit } from "../../vrm/studio-vrm-head-fit";

export const CharacterHairPreviewColors = createContext<CharacterOriginalHairColors | null>(null);
export const CharacterHairPreviewView = createContext<CharacterHairView>("hair-front");
export type CharacterHairPreviewSpec = Extract<CharacterSlotPreviewSpec, { kind: "hair" }>;

function round(value: number): string {
  return value.toFixed(4);
}

/** 같은 헤어·두상이면 같은 키(렌더 캐시 키). three.js 없이 계산한다. */
export function characterHairThumbnailKey(
  hair: AvatarForgeHairParams, head: StudioVrmHeadFit | null, view: CharacterHairView = "hair-front",
): string {
  const fit = head ?? null;
  return [
    view, buildStudioVrmHairGeometryIdentity(hair),
    fit ? [Math.abs(fit.center[0]), fit.center[1], Math.abs(fit.center[2])].map(round).join(",") : "standard",
    fit ? [
      fit.radiusX, fit.radiusY, fit.radiusZ, fit.faceFront, fit.eyeCenter[1],
      fit.torsoRatio ?? 1, fit.chestDepth ?? 0, fit.collarClearance ?? 0, fit.backClearance ?? 0,
    ].map(round).join(",") : "",
  ].join("|");
}

/** 카드 한 장이 그릴 헤어 파라미터. 선택된 카드는 지금 헤어, 나머지는 지금 색 + 카드 형태. */
export function resolveCharacterHairCardParams(
  spec: CharacterHairPreviewSpec,
  live: AvatarForgeHairParams | null,
  selected: boolean,
  originalColors: CharacterOriginalHairColors | null = null,
): AvatarForgeHairParams {
  if (selected && live && live.style === spec.style) return live;
  const entry = CHARACTER_SLOT_CATALOG.entries.find(
    (item) => item.apply.kind === "forge-hair" && (item.apply.hair.style ?? "none") === spec.style,
  );
  const card = entry?.apply.kind === "forge-hair"
    ? entry.apply.hair
    : { style: spec.style, bangStyle: spec.bangStyle, length: spec.length, volume: spec.volume };
  const base = live ?? createAvatarForgeState().hair;
  return sanitizeAvatarForgeState({
    version: AVATAR_FORGE_VERSION,
    hair: mergeAvatarForgeHair(base, resolveHairCommitPatch({ ...card, style: spec.style }, base, originalColors)),
  }).hair;
}

const photographed = new WeakMap<CharacterHairPreviewSpec, { palette: string; identity: string }>();

// 색·가닥·길이가 촬영한 모양과 같을 때만 예시를 쓴다. 원본 가시성은 형상 키에서 제외돼 별도로 확인한다.
export function matchesCharacterHairExample(
  spec: CharacterHairPreviewSpec, live: AvatarForgeHairParams | null, selected: boolean,
  originalColors: CharacterOriginalHairColors | null = null,
): boolean {
  if (!live) return true;
  const card = resolveCharacterHairCardParams(spec, live, selected, originalColors);
  if (!card.replaceOriginal) return false;
  if (card.style === "none") return true;
  // 번들 모델마다 촬영한 색이 다르다. 직전 모델의 키를 재사용하지 않고 카드당 한 건만 기억한다.
  const palette = originalColors ? originalColors.baseColor + "/" + originalColors.tipColor : "";
  let sample = photographed.get(spec);
  if (sample?.palette !== palette) {
    const hair = resolveCharacterHairCardParams(spec, null, false, originalColors);
    sample = { palette, identity: buildStudioVrmHairGeometryIdentity(hair) };
    photographed.set(spec, sample);
  }
  return sample.identity === buildStudioVrmHairGeometryIdentity(card);
}

export function useCharacterHairExample(spec: CharacterSlotPreviewSpec, selected: boolean, enabled: boolean) {
  const view = useContext(CharacterHairPreviewView);
  const colors = useContext(CharacterHairPreviewColors);
  const { hair } = useStudioVrmHairPreviewSource(enabled && spec.kind === "hair");
  const matches = useMemo(() => enabled && (spec.kind === "hair-original"
    || (spec.kind === "hair" && matchesCharacterHairExample(spec, hair, selected, colors))), [enabled, spec, hair, selected, colors]);
  return matches ? view : null;
}

function webglAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.WebGL2RenderingContext !== "undefined";
}

/** 헤어 카드(`spec`)의 렌더 URL. 헤어 카드가 아니거나(null) 렌더 전·불가면 null. */
export function useCharacterHairThumbnail(
  spec: CharacterHairPreviewSpec | null, selected: boolean, targetRef: RefObject<Element | null>,
): string | null {
  const view = useContext(CharacterHairPreviewView);
  const colors = useContext(CharacterHairPreviewColors);
  const source = useStudioVrmHairPreviewSource(Boolean(spec));
  const hair = useMemo(
    () => (spec ? resolveCharacterHairCardParams(spec, source.hair, selected, colors) : null),
    [spec, source.hair, selected, colors],
  );
  return useHairRenderPreview(hair, source.head, view, targetRef);
}

/** 조합 카드와 헤어 선반은 화면에 보이는 카드만 같은 렌더 큐에서 처리한다. */
export function useHairRenderPreview(
  hair: AvatarForgeHairParams | null, head: StudioVrmHeadFit | null, view: CharacterHairView,
  targetRef: RefObject<Element | null>, onUnavailable?: () => void,
): string | null {
  const key = useMemo(() => hair ? characterHairThumbnailKey(hair, head, view) : null, [hair, head, view]);
  const [rendered, setRendered] = useState<{
    readonly view: CharacterHairView; readonly head: StudioVrmHeadFit | null; readonly url: string | null;
  } | null>(null);
  const style = hair?.style ?? "none";

  const visible = useCharacterElementVisible(targetRef, style !== "none", "0px");

  useEffect(() => {
    if (!visible || !hair || !key) return;
    if (!webglAvailable()) { onUnavailable?.(); return; }
    const controller = new AbortController();
    const finish = (url: string | null) => {
      if (controller.signal.aborted) return;
      setRendered({ view, head, url });
      if (!url) onUnavailable?.();
    };
    void import("./character-sculpt-hair-thumbnail")
      .then(({ renderCharacterHairThumbnail }) => renderCharacterHairThumbnail(hair, head, controller.signal, view))
      .then(finish)
      .catch((error: unknown) => {
        console.warn("[character-shaper] 헤어 카드 썸네일을 그리지 못해 도해를 유지해요.", error);
        finish(null);
      });
    return () => controller.abort();
  }, [visible, key, hair, head, view, onUnavailable]);

  // 같은 두상에서 색을 바꿀 때만 이전 사진을 유지한다. 다른 인물이나 각도의 결과는 섞지 않는다.
  return hair && rendered?.view === view && rendered.head === head ? rendered.url : null;
}
