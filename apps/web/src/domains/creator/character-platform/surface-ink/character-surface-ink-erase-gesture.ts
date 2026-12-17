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
  let restore: (() => void) | null = null;
  const clearPreview = (): boolean => {
    if (!restore) return false;
    restore();
    restore = null;
    return true;
  };
  return {
    pointerId,
    sample(pointer, viewport) {
      const result = session.sample(pointer, viewport);
      const touched = result.point !== null;
      const group = options.group();
      if (result.added === 0 || !group) return { touched, previewChanged: false };
      // 지울 대상(대칭 짝 포함)을 모두 숨긴다. 「지나간 부분만」도 떼기 전에는 맞은 획 전체를 숨겼다가, 떼면 남는
      // 조각이 새 리본으로 다시 그려진다.
      const targets = characterSurfaceInkEraseTargets(options.document, session.hits(), targetOptions);
      clearPreview();
      restore = hideCharacterSurfaceInkStrokes(group, new Set(targets.keys()));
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
