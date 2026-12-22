/**
 * @file chunked-sqlite-keyframe.ts
 * @description 키프레임이 켜진 레이어의 변환과 불투명도(31차 개정, 설계 문서 3.14절). 타임라인 항목의 값으로 변환을 만들고, 레이어마다 어느 변환과 어느
 *              그림을 쓸지 정한다. 항목의 값은 `chunked-sqlite-timeline.ts`가 현재 프레임에서 계산한 것이다.
 *
 * CSP는 키프레임이 켜진 레이어의 그림을 변환 전 원본으로 따로 두고(`TimeLineOriginalMipmap`, 이미지 소재면 `ResizableOriginalMipmap`), 렌더 밉맵에는
 * 현재 프레임의 변환을 적용한 결과를 둔다. R0의 파일에는 그 결과의 블록이 없어(CSP가 열 때 다시 만든다) 원본을 읽어 변환해야 그림이 나온다. 이미지 소재는
 * 키프레임이 꺼져 있어도 그렇다: 놓은 결과가 저장되어 있지 않아 원본과 놓는 법(`chunked-sqlite-material.ts`)을 함께 읽는다.
 *
 * 근거: 식은 제3자 명세(S1 08), 좌표와 어느 항목을 쓰는지는 CLIP STUDIO PAINT 5.1.5(macOS)의 정적 분석(R1, 디컴파일한 코드는 옮기지 않았다)이다. R0의
 * 화상 소재 하나를 이 식으로 놓아 CSP가 저장한 미리보기와 견주었다.
 *
 * - 점 p는 `위치 + R(회전)·diag(배율)·(p - 중심)`으로 옮겨진다. 중심·위치는 캔버스 좌표, 회전은 화면에서 시계 방향의 도, 배율은 백분율이다.
 * - 원본 화소의 캔버스 좌표는 `레이어 오프셋 + 원본 오프셋 + 화소 번호`다.
 * - 이미지 소재의 키프레임은 놓기 정보의 자리·배율·회전을 자기 값으로 바꾼다. 되풀이와 품질은 놓기 정보의 것이 그대로 쓰인다(R1, R0의 미리보기로 확인).
 * - 애니메이션 폴더 안의 레이어는 자기 항목이 아니라 그 폴더의 변환을 쓴다. 키프레임이 켜진 일반 폴더의 변환은 안의 모든 것에 걸린다.
 * - 마스크는 `Mask`로 시작하는 자기 값을 따로 갖는다. 애니메이션 폴더 안의 마스크는 폴더의 그림 변환을 쓴다(R1만, R0에는 예가 없다).
 * - 2D 카메라 폴더의 값은 내보내기에만 쓰이고 캔버스의 그림을 옮기지 않는다(R0).
 */

import { clipMaterialPlacement, type ClipMaterialInfo, type ClipMaterialOriginal } from "./chunked-sqlite-material";
import { CLIP_TIMELINE_ITEM_KIND, type ClipTimelineItem } from "./chunked-sqlite-timeline";

import type { ClipFlatLayer, ClipLayerRow } from "./chunked-sqlite-layer-model";

/** 캔버스 좌표의 점. */
export interface ClipTimelinePoint {
  readonly x: number;
  readonly y: number;
}

/** 캔버스 좌표의 변환. 점을 옮기는 식은 `applyClipTimelineTransform`에 있다. */
export interface ClipTimelineTransform {
  readonly center: ClipTimelinePoint;
  readonly position: ClipTimelinePoint;
  /** 1이 원래 크기다. 음수면 뒤집힌다. */
  readonly scaleX: number;
  readonly scaleY: number;
  /** 화면에서 시계 방향. */
  readonly rotationDegrees: number;
}

const { keyframeFolder, keyframeLayer, animationFolder, animationFolderVariant } = CLIP_TIMELINE_ITEM_KIND;
/** 값이 캔버스의 그림에 걸리는 종류. */
const DRAWN_KINDS: ReadonlySet<number> = new Set([keyframeFolder, keyframeLayer, animationFolder, animationFolderVariant]);
const isAnimationFolder = (kind: number): boolean => kind === animationFolder || kind === animationFolderVariant;

/**
 * 항목의 값으로 만든 변환. 변환 값이 하나도 없거나, 캔버스에 걸리지 않는 종류이거나, 유한하지 않은 수가 있으면 null이다. 일부만 있으면 나머지는 CSP처럼
 * 중심·위치 0, 배율 100%, 회전 0으로 본다.
 */
export function clipTimelineTransform(item: ClipTimelineItem, target: "image" | "mask" = "image"): ClipTimelineTransform | null {
  if (!DRAWN_KINDS.has(item.kind)) return null;
  const prefix = target === "image" ? "Image" : "Mask";
  const [center, position, rotation, aspect, uniform] = ["Center", "Position", "Rotation", "AspectScale", "Scale"].map((name) => item.values.get(prefix + name)?.numbers);
  const scale = aspect ?? uniform;
  if (center === undefined && position === undefined && rotation === undefined && scale === undefined) return null;
  const transform: ClipTimelineTransform = {
    center: { x: center?.[0] ?? 0, y: center?.[1] ?? 0 },
    position: { x: position?.[0] ?? 0, y: position?.[1] ?? 0 },
    scaleX: (scale?.[0] ?? 100) / 100,
    scaleY: (scale?.[1] ?? scale?.[0] ?? 100) / 100,
    rotationDegrees: rotation?.[0] ?? 0,
  };
  const numbers = [transform.center.x, transform.center.y, transform.position.x, transform.position.y, transform.scaleX, transform.scaleY, transform.rotationDegrees];
  return numbers.every(Number.isFinite) ? transform : null;
}

/** 회전의 코사인과 사인. */
function turn({ rotationDegrees }: ClipTimelineTransform): readonly [cos: number, sin: number] {
  const radians = (rotationDegrees * Math.PI) / 180;
  return [Math.cos(radians), Math.sin(radians)];
}

/** 변환이 점을 옮기는 자리: `position + R(rotationDegrees)·diag(scaleX, scaleY)·(point - center)`. */
export function applyClipTimelineTransform(transform: ClipTimelineTransform, point: ClipTimelinePoint): ClipTimelinePoint {
  const { center, position, scaleX, scaleY } = transform;
  const [cos, sin] = turn(transform);
  const x = (point.x - center.x) * scaleX;
  const y = (point.y - center.y) * scaleY;
  return { x: position.x + cos * x - sin * y, y: position.y + sin * x + cos * y };
}

/** 변환이 그 자리로 옮긴 원래 점. 배율이 0이면 되돌릴 수 없어 유한하지 않은 수가 된다. */
export function invertClipTimelineTransform(transform: ClipTimelineTransform, point: ClipTimelinePoint): ClipTimelinePoint {
  const { center, position, scaleX, scaleY } = transform;
  const [cos, sin] = turn(transform);
  const x = point.x - position.x;
  const y = point.y - position.y;
  return { x: center.x + (cos * x + sin * y) / scaleX, y: center.y + (cos * y - sin * x) / scaleY };
}

/** 아무것도 옮기지 않는 변환인지. */
function isIdentity({ center, position, scaleX, scaleY, rotationDegrees }: ClipTimelineTransform): boolean {
  return center.x === position.x && center.y === position.y && scaleX === 1 && scaleY === 1 && rotationDegrees === 0;
}

/** 레이어의 불투명도(0~256). 키프레임이 켜진 레이어는 항목의 값(백분율)이 정하고, 그 밖에는 `LayerOpacity`다. */
export function clipLayerOpacityRaw(row: Pick<ClipLayerRow, "opacity" | "keyframeEnabled">, item: ClipTimelineItem | undefined): number {
  const percent = row.keyframeEnabled && item !== undefined && DRAWN_KINDS.has(item.kind) ? item.values.get("Opacity")?.numbers[0] : undefined;
  return percent === undefined || !Number.isFinite(percent) ? row.opacity : Math.round((percent * 256) / 100);
}

export interface ClipKeyframePlan {
  /** 레이어의 차례마다 아직 적용하지 않은 변환. 폴더면 안의 모든 것에 걸린다. 적용할 것이 없거나 아무것도 옮기지 않으면 싣지 않는다. */
  readonly transforms: ReadonlyMap<number, ClipTimelineTransform>;
  /** 레이어의 차례마다 그 마스크에 아직 적용하지 않은 변환. */
  readonly maskTransforms: ReadonlyMap<number, ClipTimelineTransform>;
  /** 놓기 정보를 읽은 이미지 소재 가운데 원본을 읽을 레이어의 차례마다 원본이 있는 자리와 놓는 변환. */
  readonly originals: ReadonlyMap<number, ClipMaterialOriginal>;
  /** 그림이나 마스크를 원본에서 읽을 레이어는 연결과 오프셋을 원본의 것으로 바꾼 목록. 픽셀을 푸는 데만 쓴다. */
  readonly sources: readonly ClipFlatLayer[];
}

/**
 * 레이어마다 걸 변환과 읽을 그림을 정한다. `flat`은 부모가 자식보다 앞선다. `readsPixels`는 저장된 그림을 읽는 레이어인지다: 그런 레이어는 원본이 있을
 * 때만 변환을 남긴다. 원본이 없으면 렌더 밉맵을 읽으므로 이미 변환된 그림이다. 벡터·텍스트처럼 내용을 따로 읽는 레이어는 늘 변환을 남긴다. `materials`는
 * 읽어 낸 이미지 소재의 놓기 정보다: 그런 레이어는 원본이 있으면 늘 원본을 읽는다.
 */
export function planClipKeyframes(
  flat: readonly ClipFlatLayer[],
  items: ReadonlyMap<number, ClipTimelineItem>,
  readsPixels: (index: number) => boolean,
  materials: ReadonlyMap<number, ClipMaterialInfo>,
): ClipKeyframePlan {
  const transforms = new Map<number, ClipTimelineTransform>();
  const maskTransforms = new Map<number, ClipTimelineTransform>();
  const originals = new Map<number, ClipMaterialOriginal>();
  const put = (target: Map<number, ClipTimelineTransform>, index: number, transform: ClipTimelineTransform): void => {
    if (!isIdentity(transform)) target.set(index, transform);
  };
  /** 레이어의 차례마다 그 안의 레이어가 쓸 애니메이션 폴더의 변환. 애니메이션 폴더 안이 아니면 undefined다. */
  const celTransforms: (ClipTimelineTransform | null | undefined)[] = [];
  const sources = flat.map((entry, index): ClipFlatLayer => {
    const { row } = entry;
    const { original } = row;
    const item = items.get(index);
    const own = item !== undefined && row.keyframeEnabled ? item : undefined;
    const around = entry.parentIndex === null ? undefined : celTransforms[entry.parentIndex];
    celTransforms.push(item !== undefined && isAnimationFolder(item.kind) ? (own === undefined ? null : clipTimelineTransform(own)) : around);

    let source = row;
    const maskTransform = original.maskMipmap <= 0 ? null : around === undefined ? (own === undefined ? null : clipTimelineTransform(own, "mask")) : around;
    if (maskTransform !== null) {
      put(maskTransforms, index, maskTransform);
      source = { ...source, maskMipmap: original.maskMipmap, maskRenderOffsetX: original.maskOffsetX, maskRenderOffsetY: original.maskOffsetY };
    }

    const isFolder = (row.folder & 1) !== 0;
    // 애니메이션 폴더의 변환은 폴더가 아니라 안의 레이어마다 적는다. 두 군데에 적으면 두 번 걸린다.
    const drawnKind = isFolder ? keyframeFolder : keyframeLayer;
    const transform = isFolder || around === undefined ? (own?.kind === drawnKind ? clipTimelineTransform(own) : null) : around;
    const material = original.mipmap > 0 || original.materialMipmap <= 0 ? undefined : materials.get(index);
    if (material !== undefined) {
      // 자기 키프레임은 놓기 정보의 변환을 갈음한다. 애니메이션 폴더의 변환은 놓은 그림에 한 번 더 걸린다.
      const isKeyed = around === undefined && transform !== null;
      const [renderOffsetX, renderOffsetY] = isKeyed ? [original.offsetX, original.offsetY] : [0, 0];
      const origin = { x: row.offsetX + renderOffsetX, y: row.offsetY + renderOffsetY };
      originals.set(index, { origin, placement: isKeyed ? null : clipMaterialPlacement(material, origin) });
      if (transform !== null) put(transforms, index, transform);
      source = { ...source, renderMipmap: original.materialMipmap, renderOffsetX, renderOffsetY };
    } else if (transform !== null) {
      if (!readsPixels(index)) {
        put(transforms, index, transform);
      } else {
        const mipmap = original.mipmap > 0 ? original.mipmap : around === undefined ? original.materialMipmap : 0;
        if (mipmap > 0) {
          put(transforms, index, transform);
          source = { ...source, renderMipmap: mipmap, renderOffsetX: original.offsetX, renderOffsetY: original.offsetY };
        }
      }
    }
    return source === row ? entry : { ...entry, row: source };
  });
  return { transforms, maskTransforms, originals, sources };
}
