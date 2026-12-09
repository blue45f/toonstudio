/**
 * 자동 명암 "선화 참조"의 후보·기본값·참조 레이어 매핑(순수·결정적, DOM 없음, REA 10회차).
 *
 * - 후보: 대상과 페이지 범위가 겹치는(studioFillLayerPageBounds·studioFillPageBoundsIntersect) 표시 그림 레이어. 숨김(그룹
 *   숨김 포함)·대상 자신·움직이는 그림(셀 애니메이션·GIF)·조정 레이어는 뺀다. 위에서 아래 순(문서 배열의 뒤가 위)이다.
 *   마스터 편집 중에는 후보를 만들지 않는다(커밋도 이미 거절한다).
 * - 기본값: 참조 플래그(fillReference)가 켜진 레이어 → 대상보다 위에 있는 역할 lineart 중 가장 가까운 것 → 없음.
 *   추측 감지는 하지 않는다(채색 레이어를 벽으로 잘못 쓸 수 있다).
 * - 쓸 수 없는 후보(목록에는 이유와 함께 보이지만 고를 수 없고 기본값도 되지 않는다):
 *   - skewed: 기울인 레이어. 참조 합성 행렬은 위치·배율·회전·반전만 옮겨 캔버스에 보이는 기울임과 어긋난다.
 *   - masked·clipped: 레이어 마스크가 켜졌거나 아래로 클리핑된 레이어. 보이는 선과 원본 src가 다르다.
 *   - unreadable: 팀 소재(work-asset:)·연결된 3D(studio-opfs-cas: 등) 원본. 브라우저 그림 로더로 읽을 수 없다.
 *   대상이 기울었으면 후보 전체를 만들지 않는다(studioShadingLineArtTargetBlock). 레이어 필터·효과는 반영하지 않는다(원본 선을 읽는다).
 * - 매핑: 호스트의 고급 채우기 참조 목록(advancedFillRasterLayers)과 같은 필드로 StudioFillReferenceLayer를 만든다.
 * - 키: 참조 합성을 다시 해야 하는지 가르는 필드 튜플. 대상은 변형(위치·크기·회전·반전·기울임)과 자연 크기만 담는다(합성은
 *   대상 픽셀을 그리지 않는다 — 대상 픽셀이 바뀌면 마스크 단계만 다시 한다). 선화는 id·src·변형·기울임·불투명도를 담는다.
 *   문자열로 잇지 않고 필드끼리 비교한다.
 */
import { isMovingImage, studioComicOcrReservedSourceCode } from "../onnx-comic-ocr/studio-comic-ocr-geometry";
import { elementLabel } from "../studio-element-label";
import { studioFillLayerPageBounds, studioFillPageBoundsIntersect, type StudioFillReferenceLayer } from "../studio-fill-reference";
import { isEffectivelyHidden, type LayerGroup } from "../studio-layers";

import type { El } from "../studio-element-model";

export interface StudioShadingLayerContext {
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly masterEditMode?: boolean;
  readonly pageId?: string;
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
  /** 쓸 수 없는 이유(없으면 쓸 수 있다). */
  readonly unavailable: StudioShadingLineArtUnavailableCode | null;
}

/** 후보를 쓸 수 없는 이유. 문구 키는 `studio.shadingLineArt.unavailable.<code>`다. */
export type StudioShadingLineArtUnavailableCode = "skewed" | "masked" | "clipped" | "unreadable";

function hasSkew(element: StudioShadingImageElement): boolean {
  const skewed = (value: number | undefined) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) > 1e-9;
  return skewed(element.skewX) || skewed(element.skewY);
}

/** 대상 자체를 선화와 맞출 수 없는 이유(기울임). 있으면 후보를 만들지 않는다. */
export function studioShadingLineArtTargetBlock(target: StudioShadingImageElement): "skewed" | null {
  return hasSkew(target) ? "skewed" : null;
}

/** 선화 후보를 쓸 수 없는 이유(먼저 풀어야 할 것부터: 원본 → 기울임 → 마스크 → 클리핑). */
export function studioShadingLineArtUnavailableCode(element: StudioShadingImageElement): StudioShadingLineArtUnavailableCode | null {
  if (studioComicOcrReservedSourceCode(element.src) !== null) return "unreadable";
  if (hasSkew(element)) return "skewed";
  if (typeof element.maskSrc === "string" && element.maskSrc.trim() !== "" && element.maskEnabled !== false) return "masked";
  if (element.clipBelow === true) return "clipped";
  return null;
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
  if (!target || target.type !== "image" || studioShadingLineArtTargetBlock(target) !== null) return [];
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
      unavailable: studioShadingLineArtUnavailableCode(element),
    });
  }
  return result;
}

/** 기본 선화: 참조 플래그 → 대상 바로 위에 가장 가까운 선화 역할 → 없음(쓸 수 없는 후보는 건너뛴다). 후보는 위에서 아래 순이어야 한다. */
export function pickDefaultStudioShadingLineArt(candidates: readonly StudioShadingLineArtCandidate[]): string | null {
  const usable = candidates.filter((candidate) => candidate.unavailable === null);
  const reference = usable.find((candidate) => candidate.reference);
  if (reference) return reference.id;
  const above = usable.filter((candidate) => candidate.above && candidate.lineartRole);
  return above.length > 0 ? (above[above.length - 1]?.id ?? null) : null;
}

/** 참조 합성을 다시 해야 하는지 가르는 필드 튜플. */
export type StudioShadingLineArtKey = readonly (string | number | boolean | null)[];

/** 대상(변형·자연 크기, src는 빼고)과 선화 레이어(src·변형)의 합성 키. 불투명도는 합성에 굽지 않으므로 넣지 않는다. */
export function studioShadingLineArtKey(
  target: StudioShadingImageElement,
  targetNatural: { readonly width: number; readonly height: number },
  layer: StudioShadingImageElement,
): StudioShadingLineArtKey {
  const placement = (entry: StudioShadingImageElement) => [
    entry.id,
    entry.x,
    entry.y,
    entry.width,
    entry.height,
    entry.rotation ?? 0,
    entry.flipped === true,
    entry.flippedY === true,
    entry.skewX ?? 0,
    entry.skewY ?? 0,
  ];
  return [...placement(target), targetNatural.width, targetNatural.height, ...placement(layer), layer.src];
}

export function sameStudioShadingLineArtKey(a: StudioShadingLineArtKey | null, b: StudioShadingLineArtKey | null): boolean {
  if (!a || !b || a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) if (a[index] !== b[index]) return false;
  return true;
}
