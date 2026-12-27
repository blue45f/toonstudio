/**
 * 워크벤치의 프리셋 펜선 동작(G12) — 묶음 프리셋에 펜선을 담고, 적용할 때 고른 선택지대로 펜선 변경을 계산한다.
 *
 * 계산만 한다. 커밋은 바인딩의 `commitPreset(…, { ink })` 한 번이라 실행 취소 한 단계로 묶인다
 * (문서 권한 바인딩은 같은 문서 명령, 호스트 이력 바인딩은 같은 기록 단계의 링크).
 */
import { Scene } from "three";

import { characterPartPresetHasInk, type CharacterPartPreset } from "../presets/character-part-preset";
import {
  mergeCharacterPresetInk,
  parseCharacterPartPresetInk,
  type CharacterPartPresetInk,
  type CharacterPresetInkChoice,
} from "../presets/character-part-preset-ink";
import { captureCharacterPresetInk, reprojectCharacterPresetInk } from "../surface-ink/character-surface-ink-transfer";
import { reconcileCharacterSurfaceInkTopology, upgradeReconciledPresetInk } from "../surface-ink/character-surface-ink-three-mesh";
import { presetNotice } from "./character-preset-copy";
import { characterSurfaceInkNotices } from "../surface-ink/character-surface-ink-notices";

import type { CharacterPresetCommitInk } from "../sculpt-workspace/character-sculpt-ui-contract";
import type { CharacterSurfaceInkDocument } from "../surface-ink/character-surface-ink";
import type { StudioVrmHeadMeasureTarget } from "../../vrm/studio-vrm-head-measure";

export interface CharacterPresetInkResultCounts {
  readonly exact: number;
  readonly canonical: number;
  readonly failed: number;
  readonly removed: number;
}

type CharacterPresetInkCommitPlan =
  | { readonly ok: true; readonly ink: CharacterPresetCommitInk; readonly summary: string; readonly stats: CharacterPresetInkResultCounts }
  | { readonly ok: false; readonly reason: string };

let applySequence = 0;

function applyId(): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID().slice(0, 8);
  } catch {
    // 아래 순번으로 대신한다.
  }
  applySequence += 1;
  return `${Date.now().toString(36)}${applySequence.toString(36)}`;
}

/** 뷰포트 캡처 핸들(`h.captureRef.current`)의 장면. */
function characterCaptureScene(capture: unknown): Scene | null {
  if (!capture || typeof capture !== "object" || !("scene" in capture)) return null;
  return capture.scene instanceof Scene ? capture.scene : null;
}

/** 적용 결과를 한 문장으로 알린다(해요체). */
export function describeCharacterPresetInkResult(result: CharacterPresetInkResultCounts, choice: CharacterPresetInkChoice): string {
  const parts: string[] = [];
  if (choice === "replace" && result.removed > 0) parts.push(presetNotice("그 파츠의 기존 펜선 {count}획을 지웠어요", "Removed existing ink strokes on those parts ({count})", { count: result.removed }));
  if (result.exact > 0) parts.push(presetNotice("펜선 {count}획을 그대로 옮겼어요", "Transferred ink strokes unchanged ({count})", { count: result.exact }));
  if (result.canonical > 0) parts.push(presetNotice("{count}획은 얼굴 기준점으로 다시 맞췄어요", "Repositioned strokes using facial landmarks ({count})", { count: result.canonical }));
  if (result.failed > 0) parts.push(presetNotice("{count}획은 이 모델에 맞추지 못해 보관만 했어요(재투영 필요)", "Retained strokes that could not fit this model ({count}; reprojection required)", { count: result.failed }));
  return parts.join(" · ");
}

/**
 * 프리셋 펜선을 지금 모델에 다시 놓고 선택지대로 합친 펜선 변경을 만든다. `keep` 이거나 펜선이 없으면 null
 * (펜선을 바꾸지 않는다). 장면이 준비되지 않았거나 넣을 레이어에 획을 더할 수 없으면 이유를 돌려준다.
 */
/** 뷰포트 캡처 핸들 ref(`h.captureRef`). 적용하는 순간의 값을 읽는다. */
type CaptureRef = { readonly current?: unknown } | null | undefined;

export function planCharacterPresetInkCommit(input: {
  readonly preset: Pick<CharacterPartPreset, "payload">;
  readonly choice: CharacterPresetInkChoice;
  /** 그리기의 활성 레이어. 새 획을 이 레이어에 넣는다(없으면 그리기와 같은 기본 레이어). */
  readonly layerId?: string;
  readonly captureRef: CaptureRef;
  readonly vrm: StudioVrmHeadMeasureTarget | null | undefined;
  readonly modelKey: string;
  readonly current: CharacterSurfaceInkDocument;
  readonly write: (document: CharacterSurfaceInkDocument) => boolean;
}): CharacterPresetInkCommitPlan | null {
  const rawInk = input.preset.payload.ink;
  if (input.choice === "keep" || !rawInk || !characterPartPresetHasInk(input.preset)) return null;
  let ink: CharacterPartPresetInk;
  try {
    ink = parseCharacterPartPresetInk(rawInk);
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : presetNotice("프리셋의 펜선 형식이 올바르지 않아요.", "The preset ink format is invalid.") };
  }
  const scene = characterCaptureScene(input.captureRef?.current);
  if (!scene) return { ok: false, reason: presetNotice("3D 장면이 준비된 뒤 프리셋 펜선을 적용할 수 있어요.", "Wait for the 3D scene to be ready before applying preset ink.") };
  const projected = reprojectCharacterPresetInk({
    ink, scene, vrm: input.vrm, modelKey: input.modelKey, idPrefix: `preset-ink:${applyId()}`,
  });
  const merged = mergeCharacterPresetInk(input.current, projected.strokes, ink.parts, input.choice, { layerId: input.layerId });
  // 넣을 레이어가 잠기거나 숨겨졌거나 안전 한도에 걸리면 병합은 아무것도 바꾸지 않는다. 성공처럼 알리지 않고 멈춘다.
  if (merged.blocked !== null) {
    return { ok: false, reason: characterSurfaceInkNotices.presetInkBlocked(input.current, input.layerId, merged.blocked) };
  }
  const stats: CharacterPresetInkResultCounts = {
    exact: projected.exact,
    canonical: projected.canonical,
    failed: projected.failed,
    removed: merged.removed,
  };
  return {
    ok: true,
    ink: Object.freeze({ previous: input.current, next: merged.document, write: input.write }),
    summary: describeCharacterPresetInkResult(stats, input.choice),
    stats,
  };
}

/** 묶음 프리셋에 담을 펜선. 장면이 없으면 담지 못한 이유를 돌려준다. */
export function captureCharacterBundleInk(input: {
  readonly captureRef: CaptureRef;
  readonly vrm: StudioVrmHeadMeasureTarget | null | undefined;
  readonly document: CharacterSurfaceInkDocument;
  readonly inkKeys: readonly string[];
}): { readonly ink: CharacterPartPresetInk | null; readonly skipped: number; readonly reason: string | null } {
  if (input.inkKeys.length === 0) return { ink: null, skipped: 0, reason: null };
  const scene = characterCaptureScene(input.captureRef?.current);
  if (!scene) return { ink: null, skipped: 0, reason: presetNotice("3D 장면이 준비되지 않아 펜선을 담지 못했어요.", "Could not include ink because the 3D scene was not ready.") };
  const captured = captureCharacterPresetInk({ document: input.document, parts: input.inkKeys, scene, vrm: input.vrm });
  return { ink: captured.ink, skipped: captured.skipped, reason: null };
}

/** 프리셋 적용 직후 새로 붙은 비얼굴 파츠 메시가 라이브 장면에 있으면 재투영 대기 획을 승격한다. */
export function reconcileCommittedPresetInk(input: {
  readonly captureRef: CaptureRef;
  readonly modelKey: string;
  readonly current: CharacterSurfaceInkDocument;
  readonly stats: CharacterPresetInkResultCounts;
  readonly choice: CharacterPresetInkChoice;
}): { readonly surfaceInk: CharacterSurfaceInkDocument; readonly summary: string } | null {
  const scene = characterCaptureScene(input.captureRef?.current);
  if (!scene || input.stats.failed <= 0) return null;
  const reconciled = reconcileCharacterSurfaceInkTopology(input.current, input.modelKey, scene);
  const upgraded = upgradeReconciledPresetInk(input.current, reconciled);
  if (upgraded === input.current) return null;
  const pendingIds = new Set<string>();
  for (const layer of input.current.layers) {
    for (const stroke of layer.strokes) {
      if (stroke.status === "needs-reprojection" && stroke.topologyRevision.startsWith("preset-ink:")) {
        pendingIds.add(`${layer.layerId}\0${stroke.strokeId}`);
      }
    }
  }
  let promoted = 0;
  for (const layer of upgraded.layers) {
    for (const stroke of layer.strokes) {
      if (stroke.status === "valid" && pendingIds.has(`${layer.layerId}\0${stroke.strokeId}`)) promoted += 1;
    }
  }
  return {
    surfaceInk: upgraded,
    summary: describeCharacterPresetInkResult({
      exact: input.stats.exact + promoted,
      canonical: input.stats.canonical,
      failed: Math.max(0, input.stats.failed - promoted),
      removed: input.stats.removed,
    }, input.choice),
  };
}

/** 호스트 동기화 뒤 늦게 붙은 비얼굴 파츠 메시가 장면에 나타나면 대기 중인 프리셋 펜선을 승격한다. */
export function reconcilePendingPresetInk(
  captureRef: CaptureRef,
  modelKey: string,
  current: CharacterSurfaceInkDocument,
): CharacterSurfaceInkDocument | null {
  const hasPending = current.layers.some((layer) =>
    layer.strokes.some((stroke) => stroke.status === "needs-reprojection" && stroke.topologyRevision.startsWith("preset-ink:")));
  if (!hasPending) return null;
  const scene = characterCaptureScene(captureRef?.current);
  if (!scene) return null;
  const reconciled = reconcileCharacterSurfaceInkTopology(current, modelKey, scene);
  const upgraded = upgradeReconciledPresetInk(current, reconciled);
  return upgraded === current ? null : upgraded;
}
