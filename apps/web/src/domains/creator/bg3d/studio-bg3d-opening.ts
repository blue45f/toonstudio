/**
 * 3D 창을 연 순간에 정하는 것: 이어서 만들 초안, 고른 컷, 처음 보일 장면.
 *
 * 컷을 고르고 열면 그 컷의 비율로 찍는다. 비율이 같으면 뷰포트의 점선 안쪽이 컷에 보일 모습 그대로다.
 */
import { LT_EXPORT_HEIGHTS } from "./StudioBackground3DTypes";
import { normalizeStudioBg3dCaptureAspectRatio } from "./studio-bg3d-capture-frame-geometry";
import {
  readStudioBg3dUnappliedDraft, resolveStudioBg3dPropsWithUnappliedDraft, studioBg3dUnappliedDraftScopeKey, type StudioBg3dUnappliedDraftEntry,
} from "./studio-bg3d-draft-session";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument, type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { studioBg3dTargetCut, type StudioBg3dTargetCut } from "./studio-bg3d-target-cut";

import type { StudioBackground3DProps } from "./StudioBackground3DTypes";

/** 컷의 비율로 찍고, 컷을 채웠을 때 흐리지 않을 높이로 만든다. 이미 더 크게 찍도록 정했으면 그 높이를 둔다. */
export function studioBg3dSceneForCut(document: StudioBg3dSceneDocument, cut: StudioBg3dTargetCut | undefined): StudioBg3dSceneDocument {
  const ratio = cut ? normalizeStudioBg3dCaptureAspectRatio(cut.width / cut.height) : null;
  if (!cut || ratio === null) return document;
  // 고를 수 있는 비율보다 길쭉한 컷은 그림이 컷보다 크게 덮는다.
  const covered = Math.max(cut.height, cut.width / ratio);
  const enough = LT_EXPORT_HEIGHTS.find((height) => height >= covered) ?? LT_EXPORT_HEIGHTS.at(-1)!;
  const serialized = serializeStudioBg3dSceneDocument({
    ...document, output: { ...document.output, exportAspectRatio: ratio, exportHeight: Math.max(document.output.exportHeight, enough) },
  });
  return (serialized && parseStudioBg3dSceneDocument(serialized)) || document;
}

export interface StudioBg3dOpening {
  /** 같은 창이 열려 있는지 가리는 열쇠. 닫혀 있으면 null이다. */
  readonly openKey: string | null;
  readonly draftScopeKey: string | null;
  readonly source: StudioBackground3DProps["sharedSceneSession"];
  readonly snapshot: StudioBg3dUnappliedDraftEntry | null;
  readonly resolution: ReturnType<typeof resolveStudioBg3dPropsWithUnappliedDraft<StudioBackground3DProps>>;
  readonly targetCut: StudioBg3dTargetCut | undefined;
  /** 저장된 장면 없이 열 때의 장면. 초안을 이어서 만들 때는 그 초안이다. */
  readonly openingScene: StudioBg3dSceneDocument;
}

/** 열려 있는 동안에는 처음 본 초안과 컷을 지킨다. 원고 모듈이 늦게 준비되거나 인물이 교체되면 같은 초안을 다시 검증한다. */
export function resolveStudioBg3dOpening(props: StudioBackground3DProps, previous: StudioBg3dOpening | null): StudioBg3dOpening {
  const openKey = props.open
    ? JSON.stringify([props.sharedStageSessionScopeKey, props.operation ?? "insert", props.cutWorkId, props.cutDocumentKey])
    : null;
  const draftScopeKey = studioBg3dUnappliedDraftScopeKey(props);
  const opened = previous?.draftScopeKey === draftScopeKey && previous.openKey === openKey ? previous : null;
  if (opened && !(opened.snapshot?.cast && opened.source !== props.sharedSceneSession)) return opened;
  const snapshot = opened ? opened.snapshot : props.open ? readStudioBg3dUnappliedDraft(draftScopeKey) : null;
  const resolution = props.open
    ? resolveStudioBg3dPropsWithUnappliedDraft(props, snapshot)
    : { effectiveProps: props, unappliedDraftEligible: false, restoredDraft: null };
  // 이미 넣은 배경을 고칠 때는 그 장면의 비율을 지킨다. 새 배경은 이어서 만들던 장면이라도 지금 고른 컷의 비율로 연다.
  const targetCut = opened ? opened.targetCut
    : props.operation === "update" || props.initialScene || props.initialDataUrl ? undefined : studioBg3dTargetCut(props.selectedCut);
  return {
    openKey, draftScopeKey, source: props.sharedSceneSession, snapshot, resolution, targetCut,
    openingScene: studioBg3dSceneForCut(resolution.restoredDraft?.document ?? DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, targetCut),
  };
}
