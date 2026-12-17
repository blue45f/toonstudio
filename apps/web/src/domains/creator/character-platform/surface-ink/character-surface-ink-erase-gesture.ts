/**
 * 3D 펜선 지우개 한 번(누르기 → 문지르기 → 떼기)(G03 D6). 문지르는 동안에는 문서를 바꾸지 않고 맞은 획의 리본만
 * 잠시 숨긴다(미리보기). 떼는 순간 `eraseCharacterSurfaceInk` 를 한 번 불러 결과 문서를 돌려주면, 런타임 훅이 그
 * 문서를 한 번 커밋한다 — 지우개 한 번이 되돌리기 한 단계다.
 *
 * 지우개는 고른(활성) 레이어의 획만 지운다. 좌우 대칭이 켜져 있으면 맞은 획의 짝도 같은 구간을 지운다.
 */
import { characterSurfaceInkEraseTargets, eraseCharacterSurfaceInk } from "./character-surface-ink-erase";
import { startCharacterSurfaceInkErase } from "./character-surface-ink-erase-hit";
import { hideCharacterSurfaceInkStrokes } from "./character-surface-ink-three-mesh";

import type {
  CharacterSurfaceInkEraseMode,
  CharacterSurfaceInkEraseResult,
  CharacterSurfaceInkEraseTargetOptions,
} from "./character-surface-ink-erase";
import type {
  CharacterSurfaceInkEraseCache,
  CharacterSurfaceInkErasePointer,
  CharacterSurfaceInkEraseViewport,
} from "./character-surface-ink-erase-hit";
import type {
  CharacterSurfaceInkDocument,
  CharacterSurfaceInkLayer,
} from "../../contracts/character-document/character-surface-ink-schema";
import type { Camera, Object3D, Scene } from "three";

export interface CharacterSurfaceInkEraseGestureOptions {
  readonly cache: CharacterSurfaceInkEraseCache;
  readonly scene: Scene;
  readonly camera: Camera;
  readonly modelRoot: Object3D | null;
  readonly modelKey: string;
  readonly generation: number;
  /** 누를 때의 저장된 문서. */
  readonly document: CharacterSurfaceInkDocument;
  /** 지울 레이어(활성 레이어). 보이고 잠기지 않았을 때만 지운다. */
  readonly layerId: string;
  readonly radiusPx: number;
  readonly mirrorPairs: boolean;
  /** 미리보기로 리본을 숨길 펜선 그룹(지금 그려진 것). */
  readonly group: () => Object3D | null;
}

interface CharacterSurfaceInkEraseGestureSample {
  /** 이번 표본에서 지우개 중심이 캐릭터 표면에 닿았는지. */
  readonly touched: boolean;
  /** 미리보기(숨긴 리본)가 바뀌었는지 — 바뀌었으면 화면을 다시 그린다. */
  readonly previewChanged: boolean;
}

export interface CharacterSurfaceInkEraseGesture {
  readonly pointerId: number;
  sample(pointer: CharacterSurfaceInkErasePointer, viewport: CharacterSurfaceInkEraseViewport): CharacterSurfaceInkEraseGestureSample;
  /** 미리보기를 되돌리고 판정을 끝낸 뒤, 지금 문서에 지우기를 한 번 적용한 결과를 돌려준다(커밋은 부른 쪽). */
  finish(
    document: CharacterSurfaceInkDocument,
    mode: CharacterSurfaceInkEraseMode,
    nextId: () => string | null,
  ): CharacterSurfaceInkEraseResult;
  /** 미리보기를 되돌리고 판정을 끝낸다. 문서는 그대로. */
  cancel(): void;
}

/** 누르는 순간. 모델이 없거나 보이지 않으면 null. */
export function beginCharacterSurfaceInkErase(
  pointerId: number,
  options: CharacterSurfaceInkEraseGestureOptions,
): CharacterSurfaceInkEraseGesture | null {
  const editableLayer = (layer: CharacterSurfaceInkLayer): boolean =>
    layer.layerId === options.layerId && layer.visible && !layer.locked;
  const session = startCharacterSurfaceInkErase({
    cache: options.cache,
    scene: options.scene,
    camera: options.camera,
    modelRoot: options.modelRoot,
    modelKey: options.modelKey,
    generation: options.generation,
    document: options.document,
    radiusPx: options.radiusPx,
    editableLayer,
  });
  if (!session) return null;
  const targetOptions: CharacterSurfaceInkEraseTargetOptions = { editableLayer, mirrorPairs: options.mirrorPairs };
  /**
   * 미리보기로 숨긴 리본. 한 번 누르는 동안 맞은 구간은 늘기만 하므로 지울 대상 획도 늘기만 한다 — 새로 대상이 된
   * 획의 리본만 더 숨기고, 이미 숨긴 획 위를 계속 문지르면 아무것도 바꾸지 않는다(움직일 때마다 다시 그리지 않는다).
   */
  let preview: { readonly group: Object3D; readonly hidden: Set<string>; readonly restores: (() => void)[] } | null = null;
  const clearPreview = (): void => {
    if (!preview) return;
    for (const restore of preview.restores) restore();
    preview = null;
  };
  return {
    pointerId,
    sample(pointer, viewport) {
      const result = session.sample(pointer, viewport);
      const touched = result.point !== null;
      const group = options.group();
      if (result.added === 0 || !group) return { touched, previewChanged: false };
      // 지울 대상(대칭 짝 포함)을 숨긴다. 「지나간 부분만」도 떼기 전에는 맞은 획 전체를 숨겼다가, 떼면 남는 조각이 새
      // 리본으로 다시 그려진다. 그사이 펜선 그룹을 다시 지었으면(실행 취소 등) 새 그룹에서 처음부터 숨긴다.
      if (preview && preview.group !== group) clearPreview();
      const shown = preview ?? { group, hidden: new Set<string>(), restores: [] };
      preview = shown;
      const fresh = new Set<string>();
      for (const strokeId of characterSurfaceInkEraseTargets(options.document, session.hits(), targetOptions).keys()) {
        if (!shown.hidden.has(strokeId)) fresh.add(strokeId);
      }
      if (fresh.size === 0) return { touched, previewChanged: false };
      shown.restores.push(hideCharacterSurfaceInkStrokes(group, fresh));
      for (const strokeId of fresh) shown.hidden.add(strokeId);
      return { touched, previewChanged: true };
    },
    finish(document, mode, nextId) {
      clearPreview();
      const hits = session.hits();
      session.dispose();
      return eraseCharacterSurfaceInk(document, hits, mode, { ...targetOptions, nextId });
    },
    cancel() {
      clearPreview();
      session.dispose();
    },
  };
}
