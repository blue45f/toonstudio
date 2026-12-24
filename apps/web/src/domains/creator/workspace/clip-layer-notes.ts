/** `.clip` 레이어를 옮기면서 남지 않거나 원본과 달라지는 것 가운데, 레이어의 설정과 옮긴 방법만 보고 아는 것을 알린다. */
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipMissingEffectNote, type ClipBakedEffect } from "./clip-edge-convert";
import { clipEnclosingFolders, isClipFolder } from "./clip-folder-groups";
import { clipLayerTransforms } from "./clip-image-convert";

export interface ClipLayerNote {
  readonly kind: string;
  readonly reason: string;
}

/** 레이어를 옮긴 방법. */
export interface ClipLayerFate {
  /** 폴더의 마스크나 클리핑을 안에 든 이미지에 나눠 적었는지. */
  readonly isHiding: boolean;
  /** 폴더의 불투명도나 합성 모드를 안에 든 레이어에 나눠 적용했는지. */
  readonly isSpread: boolean;
  readonly baked: ClipBakedEffect;
}

/** 키프레임의 변환을 적용하지 못하는 종류. */
const UNMOVED_KINDS: ReadonlySet<ClipLayer["kind"]> = new Set(["vector", "text", "fill", "frame-folder"]);
/** 요소로 옮기지 않는 종류. */
const UNPLACED_KINDS: ReadonlySet<ClipLayer["kind"]> = new Set(["story-info", "audio"]);

/** 밑그림으로 정한 레이어나 그런 폴더에 든 레이어의 역할. CSP에서 내보낼 때 빠지는 레이어를 여기서도 한 번에 숨기고 뺄 수 있다. */
export function clipDraftRole(layers: readonly ClipLayer[], layer: ClipLayer): "rough" | undefined {
  return [layer, ...clipEnclosingFolders(layers, layer)].some(({ outputAttribute }) => outputAttribute === 1) ? "rough" : undefined;
}

export function clipLayerNotes(layers: readonly ClipLayer[], layer: ClipLayer, { isHiding, isSpread, baked }: ClipLayerFate): readonly ClipLayerNote[] {
  const isShown = layer.effectiveVisible;
  const missingEffect = UNPLACED_KINDS.has(layer.kind) ? null : clipMissingEffectNote(layer, baked);
  const notes: readonly (ClipLayerNote | false | null)[] = [
    UNMOVED_KINDS.has(layer.kind) && clipLayerTransforms(layers, layer).length > 0
      && { kind: "타임라인", reason: "키프레임의 이동·크기·회전은 이미지로 가져온 레이어에만 적용돼서, 이 레이어는 변환 전 자리에 놓았어요." },
    isHiding && { kind: "폴더", reason: "폴더의 마스크와 클리핑은 폴더에 남지 않고, 안에 든 이미지마다 마스크로 나눠 적었어요." },
    isShown && isSpread && { kind: "폴더", reason: "폴더의 불투명도와 합성 모드는 안에 든 레이어마다 나눠 적용했어요. 레이어끼리 겹친 곳의 색이 원본과 다를 수 있어요." },
    isShown && layer.drawColorEnabled && layer.kind !== "paper" && baked !== "texture"
      && { kind: "레이어 컬러", reason: `레이어 컬러는 ${isClipFolder(layer) ? "폴더 안의 레이어" : "레이어"}에 입혀 가져왔어요. Studio에서는 끄거나 바꿀 수 없어요.` },
    isShown && layer.outputAttribute === 1 && { kind: "밑그림", reason: "밑그림으로 표시해 가져왔어요. 내보낼 때 뺄지 함께 낼지 고를 수 있어요." },
    missingEffect !== null && { kind: "레이어 효과", reason: missingEffect },
  ];
  return notes.flatMap((note) => (note === false || note === null ? [] : [note]));
}
