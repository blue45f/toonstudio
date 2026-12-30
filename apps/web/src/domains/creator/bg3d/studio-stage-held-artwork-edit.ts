import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioShared3dHeldArtwork } from "../contracts/studio-shared-3d-stage-collection-normalize";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dLiveSceneSnapshot } from "./studio-bg3d-scene-removal";

export interface StageHeldArtworkHost {
  readonly sharedCharacters?: readonly { readonly heldArtwork?: StudioShared3dHeldArtwork | null }[];
  readonly setError?: (message: string) => void;
}

export function stageHeldArtworkNotice() {
  return translateBilingualPair("StudioStageHeldArtwork",
    "인물의 손에서 원화 소품을 먼저 제자리로 돌려놓아 주세요.",
    "Select the character and return the artwork prop to its place first.");
}

/** 같은 파일의 다른 배치까지 잠그지 않는다. 임시로 모델을 읽지 못해도 결합한 인스턴스는 보호한다. */
export function isStageHeldArtwork(host: StageHeldArtworkHost, target: string | ReadonlySet<string> | null | undefined) {
  return Boolean(target && host.sharedCharacters?.some(({ heldArtwork }) => heldArtwork
    && (typeof target === "string" ? target === heldArtwork.propNodeId : target.has(heldArtwork.propNodeId))));
}

export function blockStageHeldArtwork(host: StageHeldArtworkHost, target: string | ReadonlySet<string> | null | undefined) {
  if (!isStageHeldArtwork(host, target)) return false;
  host.setError?.(stageHeldArtworkNotice());
  return true;
}

function moved(before: BgCustomModelInstance, after: BgCustomModelInstance) {
  if (before === after) return false;
  return Boolean(before.modelId !== after.modelId || after.visible === false || after.locked || after.parentId
    || after.handGrip || after.linkedSourceId || after.animation
    || (after.constraints?.enabled && (after.constraints.aims.length || after.constraints.twoBoneIks.length))
    || before.position.some((value, i) => value !== after.position[i])
    || before.rotation.some((value, i) => value !== after.rotation[i])
    || before.scale.some((value, i) => value !== after.scale[i]));
}

/** 이력과 실제 적용 양쪽에서 같은 계획을 검사한다. 다른 물체 편집이나 값이 같은 복원본은 허용한다. */
export function conflictsWithHeldArtwork(
  host: StageHeldArtworkHost,
  before: StudioBg3dLiveSceneSnapshot,
  next: StudioBg3dLiveSceneSnapshot,
): boolean {
  for (const { heldArtwork } of host.sharedCharacters ?? []) {
    if (!heldArtwork) continue;
    const { propNodeId: id, hash } = heldArtwork;
    const original = before.customModels.find(model => model.id === id);
    if (!original) continue;
    if (next.customModels !== before.customModels) {
      const matches = next.customModels.filter(model => model.id === id);
      if (matches.length !== 1 || !matches[0] || moved(original, matches[0])) return true;
      if (next.customModels.some(model => model.parentId === id || (model.linkedSourceId === id
        && !before.customModels.some(prev => prev.id === model.id && prev.linkedSourceId === id)))) return true;
    }
    if (next.primitives !== before.primitives && next.primitives.some(node => node.id === id || node.parentId === id)) return true;
    if (next.document !== before.document) {
      if (next.document.pinnedVersionedCut || next.document.output.sixPassLt) return true;
      const attachment = before.document.attachments.find(file => file.hash === hash);
      if (attachment) {
        const files = next.document.attachments.filter(file => file.id === attachment.id || file.hash === hash);
        if (files.length !== 1 || files[0]?.id !== attachment.id || files[0].hash !== hash) return true;
      }
    }
    const hidden = next.document.meta?.hiddenTags;
    if (hidden?.length && next.customModels.find(model => model.id === id)?.tags?.some(tag => hidden.includes(tag))) return true;
  }
  return false;
}
