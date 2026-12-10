import { translateNow } from "@/shared/lib/i18n";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import { planStudioFreeLayerEditCommit } from "../../ai/studio-free-image-layer-edit-plan";
import { inspectStudioFreeLayerEditTarget, STUDIO_FREE_LAYER_EDIT_TARGET_COPY } from "../../ai/studio-free-image-layer-edit-target";
import {
  CHARACTER_EXPRESSION_OPTIONS, CHARACTER_OUTFIT_OPTIONS, CHARACTER_POSE_OPTIONS,
  readCharacterImagePreset, type CharacterImagePreset,
} from "../../comic/character-image-presets";
import type { StudioAiGeneratedAssetProvenance } from "../../ai/studio-ai-generated-asset-model";
import type { ImageEl } from "../../studio-element-model";
import type { StudioCuttoonEditorViewSession } from "../StudioCuttoonEditorViewSession";

import "../../ai/studio-free-image-layer-edit-i18n";

const t = (ko: string, en: string) => translateBilingualPair("studio.characterImageEdit", ko, en);

export type CharacterImageEditHost = Pick<StudioCuttoonEditorViewSession,
  "studioAuthUserId" | "saveIntentScope" | "studioRoute" | "studioRevisionProjectGenerationRef"
  | "currentPageId" | "currentPageIdRef" | "selected" | "elements" | "groups"
  | "masterEditMode" | "activeSurfaceReviewLocked" | "pageEditLocked" | "collaborationDocumentLocked"
  | "collaborationDocumentUnavailable" | "sourceHydrationPending" | "workHydrationFailed" | "saving"
  | "commit" | "patchEl" | "resetPixelSelectionHistoryState">;

export interface CharacterImageEditBasis {
  readonly scope: string;
  readonly image: ImageEl;
  readonly src: string;
  readonly authRevision: number;
  readonly aiRevision: number;
  readonly requested: CharacterImagePreset;
  readonly resetFlip: boolean;
}

export function characterImageEditScope(host: CharacterImageEditHost): string {
  const route = host.studioRoute;
  return JSON.stringify([
    host.studioAuthUserId, host.saveIntentScope?.ownerId ?? null, host.saveIntentScope?.documentKey ?? null,
    route.projectId, route.documentId, route.draftId, route.workId,
    host.currentPageId, host.studioRevisionProjectGenerationRef.current,
  ]);
}

export function characterImageEditHostLocked(host: CharacterImageEditHost): boolean {
  return Boolean(host.saveIntentScope && host.saveIntentScope.ownerId !== host.studioAuthUserId)
    || host.saving || host.masterEditMode || host.activeSurfaceReviewLocked || host.pageEditLocked
    || host.collaborationDocumentLocked || host.collaborationDocumentUnavailable
    || host.sourceHydrationPending || host.workHydrationFailed;
}

export function characterImageEditTargetReason(host: CharacterImageEditHost) {
  return inspectStudioFreeLayerEditTarget(host.selected, {
    mode: "fill", masterEditMode: host.masterEditMode, groups: host.groups,
    reviewLocked: host.activeSurfaceReviewLocked || host.pageEditLocked,
    collaborationLocked: host.collaborationDocumentLocked || host.collaborationDocumentUnavailable,
    keepBackup: true,
  });
}

export function captureCharacterImageEdit(
  host: CharacterImageEditHost, requested: CharacterImagePreset, authRevision: number, aiRevision: number, resetFlip = false,
): CharacterImageEditBasis {
  const parsed = readCharacterImagePreset(requested);
  if (!Object.keys(parsed).length || Object.keys(parsed).length !== Object.keys(requested).length) {
    throw new Error(t("지원하는 표정·포즈·의상 중에서 골라 주세요.", "Choose a supported expression, pose or outfit."));
  }
  if (host.selected?.type !== "image" || characterImageEditHostLocked(host)) {
    throw new Error(t("편집 가능한 그림 레이어를 선택하고 잠금·저장 상태를 확인해 주세요.", "Select an editable image layer and check locks and saving status."));
  }
  const blocked = characterImageEditTargetReason(host);
  if (blocked === "clipped") throw new Error(t("원본을 보관하려면 아래로 클리핑을 해제한 뒤 다시 선택해 주세요.", "Turn off clipping to the layer below, then select the image again so the original can be kept."));
  if (blocked) {
    const [key, fallback] = STUDIO_FREE_LAYER_EDIT_TARGET_COPY[blocked];
    throw new Error(translateNow(key, fallback));
  }
  return { scope: characterImageEditScope(host), image: host.selected, src: host.selected.src, requested: parsed, authRevision, aiRevision, resetFlip };
}

/** 화면·인증·AI 설정·원본 중 하나라도 바뀐 결과는 현재 문서에 반영하지 않는다. */
export function isCharacterImageEditCurrent(
  basis: CharacterImageEditBasis, host: CharacterImageEditHost, authRevision: number, aiRevision: number,
): boolean {
  return basis.scope === characterImageEditScope(host)
    && basis.authRevision === authRevision && basis.aiRevision === aiRevision
    && host.currentPageIdRef.current === host.currentPageId
    && host.selected === basis.image && host.selected.src === basis.src
    && host.elements.some((element) => element === basis.image)
    && !characterImageEditHostLocked(host) && !characterImageEditTargetReason(host);
}

/** 선택한 항목만 수정한다. 고르지 않은 포즈나 의상을 기본값으로 덮지 않는다. */
export function characterImageEditPrompt(requested: CharacterImagePreset): string {
  const value = readCharacterImagePreset(requested);
  const expression = CHARACTER_EXPRESSION_OPTIONS.find((item) => item.id === value.expressionId);
  const pose = CHARACTER_POSE_OPTIONS.find((item) => item.id === value.poseId);
  const outfit = CHARACTER_OUTFIT_OPTIONS.find((item) => item.id === value.outfitId);
  if (!expression && !pose && !outfit) throw new Error(t("수정할 항목을 골라 주세요.", "Choose an item to edit."));
  return [
    "Edit the character in this exact source image. Keep the same identity, face design, hairstyle, art style and line quality.",
    expression ? "Change the facial expression only to: " + expression.id + " (" + expression.labelKo + "; " + expression.nuanceKo + ")." : "Keep the current facial expression.",
    pose ? "Change the body pose to: " + pose.id + " (" + pose.labelKo + "). Keep the same character proportions." : "Keep the current body pose and proportions.",
    outfit ? "Change the clothing to: " + outfit.labelKo + " (" + outfit.id + ")." : "Keep the current clothing, colors and accessories.",
    "Keep unrelated characters and background unchanged. Preserve canvas framing, dimensions and transparency. Do not add lettering or a new background.",
  ].join("\n");
}

/** 원본 백업·실제 src·수정 지시를 하나의 기존 문서 commit으로 적용할 계획. */
export function planCharacterImageEdit(
  basis: CharacterImageEditBasis, host: CharacterImageEditHost,
  result: { readonly dataUrl: string; readonly provenance: StudioAiGeneratedAssetProvenance },
  authRevision: number, aiRevision: number,
) {
  if (!isCharacterImageEditCurrent(basis, host, authRevision, aiRevision)) return { ok: false as const, reason: "stale" as const };
  const plan = planStudioFreeLayerEditCommit({
    elements: host.elements, groups: host.groups, targetId: basis.image.id, expectedSrc: basis.src,
    nextSrc: result.dataUrl, provenance: result.provenance, keepBackup: true,
    backupName: t("캐릭터 수정 전 원본", "Original before character edit"),
  });
  if (!plan.ok) return plan;
  return {
    ...plan,
    elements: plan.elements.map((element) => element.id === basis.image.id && element.type === "image"
      ? { ...element, ...(basis.resetFlip ? { flipped: false } : {}), characterImagePreset: { ...readCharacterImagePreset(element.characterImagePreset), ...basis.requested } }
      : element),
  };
}
