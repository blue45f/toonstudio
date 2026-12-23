/**
 * @file chunked-sqlite-layer-clipping.ts
 * @description 클리핑된 레이어를 자르는 기준 레이어, CSP가 그리는 레이어, 통과 폴더를 가른다(31차 개정, 설계 문서 3.15절).
 *
 * 근거: CLIP STUDIO PAINT 5.1.5(macOS)의 정적 분석(R1, 디컴파일한 코드는 옮기지 않았다). R0에서는 빈 폴더에 맞춘 레이어가 아무것도 그리지 않는 것과,
 * 묶음이 기준의 합성 모드로 얹히는 것을 CSP가 저장한 미리보기로 확인했다. 숨은 기준, 셀, 기준이 되지 못하는 레이어는 R0에 보이는 예가 없다.
 *
 * - 기준은 같은 폴더에서 아래로 가며 처음 만나는, 클리핑이 꺼진 레이어다. 사이의 클리핑된 레이어는 모두 같은 기준을 쓴다.
 * - 그 레이어가 색조 보정, 통과 폴더, 선택 영역·오디오·보이스 레이어거나 출력 속성이 보통이 아니면(밑그림 등) 기준이 없다. 더 내려가지 않는다.
 * - 애니메이션 셀(애니메이션 폴더 바로 아래의 레이어)과 출력 속성이 보통이 아닌 레이어는 클리핑이 켜져 있어도 기준이 없다.
 * - 기준이 없으면 자르지 않고 그대로 그린다. 기준이 보이지 않으면 클리핑된 레이어도 그리지 않는다. 기준이 비어 있으면 아무것도 그려지지 않는다.
 * - 통과 폴더는 합성 모드가 통과이고 레이어 효과가 모두 꺼진 폴더다. 효과가 켜져 있으면 일반 합성으로 따로 합친다.
 */

import { CLIP_PASS_THROUGH_COMPOSITE, type ClipFlatLayer, type ClipLayerRow } from "./chunked-sqlite-layer-model";

import type { ClipLayerKind } from "./chunked-sqlite-document-types";
import type { ClipLayerEffects } from "./chunked-sqlite-effect-types";

const isShown = (row: ClipLayerRow): boolean => (row.visibility & 1) !== 0;

/** 바탕 위에 바로 그리는 통과 폴더인지. `effects`는 켜진 레이어 효과의 설정이다(효과가 없거나 읽지 못했으면 undefined). */
export function isClipPassThroughFolder(row: ClipLayerRow, kind: ClipLayerKind, effects: ClipLayerEffects | undefined): boolean {
  return (kind === "folder" || kind === "frame-folder") && row.composite === CLIP_PASS_THROUGH_COMPOSITE && (effects?.enabled.length ?? 0) === 0;
}

/** 레이어마다 그것을 자르는 기준의 위치. 클리핑이 꺼졌거나 기준이 없으면 null이다. `flat`은 같은 폴더 안에서 위쪽 레이어가 앞선다. */
export function findClipBases(flat: readonly ClipFlatLayer[], kinds: readonly ClipLayerKind[], passThrough: readonly boolean[]): (number | null)[] {
  const bases = new Array<number | null>(flat.length).fill(null);
  /** 폴더마다 지금까지 만난 가장 위의 기준. */
  const nearest = new Map<number | null, number | null>();
  for (let index = flat.length - 1; index >= 0; index -= 1) {
    const { row, parentIndex } = flat[index]!;
    if ((row.clip & 1) === 0) {
      const { selectionArea, voice } = row.markers;
      const unusable = kinds[index] === "adjustment" || kinds[index] === "audio" || passThrough[index]! || selectionArea || voice || row.outputAttribute !== 0;
      nearest.set(parentIndex, unusable ? null : index);
      continue;
    }
    const isCel = parentIndex !== null && flat[parentIndex]!.row.animationFolder;
    if (!isCel && row.outputAttribute === 0) bases[index] = nearest.get(parentIndex) ?? null;
  }
  return bases;
}

/**
 * 레이어마다 CSP가 현재 프레임에 그리는지: 자신과 자신의 기준이 켜져 있고, 자신을 담은 폴더도 모두 그렇다. `hidden`은 타임라인이 숨긴 레이어다.
 * `flat`은 부모가 자식보다 앞선다.
 */
export function resolveClipVisibility(flat: readonly ClipFlatLayer[], bases: readonly (number | null)[], hidden: ReadonlySet<number>): boolean[] {
  const own = flat.map(({ row }, index) => isShown(row) && !hidden.has(index));
  const visible: boolean[] = [];
  flat.forEach(({ parentIndex }, index) => {
    const base = bases[index] ?? null;
    visible.push(own[index]! && (base === null || own[base]!) && (parentIndex === null || visible[parentIndex]!));
  });
  return visible;
}
