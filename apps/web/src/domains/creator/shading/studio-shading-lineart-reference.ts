/**
 * 자동 명암 "선화 참조"의 후보·기본값·참조 레이어 매핑(순수·결정적, DOM 없음, REA 10회차).
 *
 * - 후보: 대상과 페이지 범위가 겹치는(studioFillLayerPageBounds·studioFillPageBoundsIntersect) 표시 그림 레이어. 숨김(그룹
 *   숨김 포함)·대상 자신·움직이는 그림(셀 애니메이션·GIF)·조정 레이어는 뺀다. 위에서 아래 순(문서 배열의 뒤가 위)이다.
 *   마스터 편집 중에는 후보를 만들지 않는다(커밋도 이미 거절한다).
 * - 기본값: 참조 플래그(fillReference)가 켜진 레이어 → 대상보다 위에 있는 역할 lineart 중 가장 가까운 것 → 없음.
 *   추측 감지는 하지 않는다(채색 레이어를 벽으로 잘못 쓸 수 있다).
 * - 매핑: 호스트의 고급 채우기 참조 목록(advancedFillRasterLayers)과 같은 필드로 StudioFillReferenceLayer를 만든다.
 * - 키: 참조를 다시 읽어야 하는지 가르는 필드 튜플(id·src·위치·크기·회전·반전·불투명도). 문자열로 잇지 않고 필드끼리 비교한다.
 */
import { isMovingImage } from "../onnx-comic-ocr/studio-comic-ocr-geometry";
import { elementLabel } from "../studio-element-label";
import { studioFillLayerPageBounds, studioFillPageBoundsIntersect, type StudioFillReferenceLayer } from "../studio-fill-reference";
import { isEffectivelyHidden, type LayerGroup } from "../studio-layers";

import type { El } from "../studio-element-model";

export interface StudioShadingLayerContext {
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly masterEditMode?: boolean;
}

export type StudioShadingImageElement = Extract<El, { type: "image" }>;

export interface StudioShadingLineArtCandidate {
  readonly id: string;
  readonly name: string;
  /** 대상보다 위에 있는지. */
  readonly above: boolean;
  /** 참조 플래그(fillReference)가 켜져 있는지. */
  readonly reference: boolean;
  /** 레이어 역할이 선화(lineart)인지. */
  readonly lineartRole: boolean;
}

/** 요소 → 참조 합성용 레이어(호스트 advancedFillRasterLayers와 같은 필드). */
export function toStudioFillReferenceLayer(element: StudioShadingImageElement, groups: readonly LayerGroup[]): StudioFillReferenceLayer {
  return {
    id: element.id,
    name: element.name || elementLabel(element),
    src: element.src,
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
    rotation: element.rotation,
    flipped: element.flipped,
    flippedY: element.flippedY,
    opacity: element.opacity,
    hidden: isEffectivelyHidden(element, [...groups]),
    fillReference: element.fillReference,
  };
}

function isPictureLayer(element: El): element is StudioShadingImageElement {
  return element.type === "image" && !element.adjustmentLayer && !isMovingImage(element);
}

/** 대상과 겹치는 표시 그림 레이어(위에서 아래 순). */
export function collectStudioShadingLineArtCandidates(
  context: StudioShadingLayerContext | null | undefined,
  targetId: string,
): StudioShadingLineArtCandidate[] {
  if (!context || context.masterEditMode) return [];
  const { elements, groups } = context;
  const targetIndex = elements.findIndex((element) => element.id === targetId);
  const target = elements[targetIndex];
  if (!target || target.type !== "image") return [];
  const targetBounds = studioFillLayerPageBounds(toStudioFillReferenceLayer(target, groups));
  const result: StudioShadingLineArtCandidate[] = [];
  for (let index = elements.length - 1; index >= 0; index -= 1) {
    const element = elements[index];
    if (!element || index === targetIndex || !isPictureLayer(element)) continue;
    const layer = toStudioFillReferenceLayer(element, groups);
    if (layer.hidden || !studioFillPageBoundsIntersect(studioFillLayerPageBounds(layer), targetBounds)) continue;
    result.push({
      id: element.id,
      name: layer.name,
      above: index > targetIndex,
      reference: element.fillReference === true,
      lineartRole: element.layerRole === "lineart",
    });
  }
  return result;
}

/** 기본 선화: 참조 플래그 → 대상 바로 위에 가장 가까운 선화 역할 → 없음. 후보는 위에서 아래 순이어야 한다. */
export function pickDefaultStudioShadingLineArt(candidates: readonly StudioShadingLineArtCandidate[]): string | null {
  const reference = candidates.find((candidate) => candidate.reference);
  if (reference) return reference.id;
  const above = candidates.filter((candidate) => candidate.above && candidate.lineartRole);
  return above.length > 0 ? (above[above.length - 1]?.id ?? null) : null;
}

/** 참조를 다시 읽어야 하는지 가르는 필드 튜플. */
export type StudioShadingLineArtKey = readonly (string | number | boolean | null)[];

/** 대상(지금 읽는 src)과 참조 레이어의 키. */
export function studioShadingLineArtKey(target: StudioFillReferenceLayer, layer: StudioFillReferenceLayer): StudioShadingLineArtKey {
  const fields = (entry: StudioFillReferenceLayer) => [
    entry.id,
    entry.src,
    entry.x,
    entry.y,
    entry.width,
    entry.height,
    entry.rotation ?? 0,
    entry.flipped === true,
    entry.flippedY === true,
    entry.opacity ?? 1,
  ];
  return [...fields(target), ...fields(layer)];
}

export function sameStudioShadingLineArtKey(a: StudioShadingLineArtKey | null, b: StudioShadingLineArtKey | null): boolean {
  if (!a || !b || a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) if (a[index] !== b[index]) return false;
  return true;
}
