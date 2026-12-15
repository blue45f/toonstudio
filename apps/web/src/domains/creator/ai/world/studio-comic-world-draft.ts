import { isAllowedImageDataUrl } from "@toonstudio/contracts/image-attach";
import type { StudioComicWorldPlace } from "@toonstudio/contracts/studio-comic-world";
import type { ScenarioPreviewItem } from "../../workspace/scenario-layout";
import { createStudioComicWorldPlace } from "./studio-comic-world-import";

export interface StudioComicWorldDraftSource {
  readonly id: string;
  readonly name?: string;
  readonly description: string;
  readonly originalText?: string;
  readonly referenceImage?: string | null;
  readonly aliases?: readonly string[];
  readonly visualAnchors?: readonly string[];
}

/** 길이 제한은 저장 시 검토한다. 가져온 원문을 자동으로 잘라 저장하지 않는다. */
export function createStudioComicWorldDraft(source: StudioComicWorldDraftSource): StudioComicWorldPlace {
  return createStudioComicWorldPlace({ name: source.name ?? "", description: source.description,
    aliases: [...(source.aliases ?? [])], visualAnchors: [...(source.visualAnchors ?? [])], referenceImage: source.referenceImage ?? null });
}

export function sameStudioComicWorldDraftSource(left: StudioComicWorldDraftSource, right: StudioComicWorldDraftSource): boolean {
  return left.id === right.id && left.name === right.name && left.description === right.description
    && left.originalText === right.originalText && left.referenceImage === right.referenceImage
    && JSON.stringify(left.aliases) === JSON.stringify(right.aliases) && JSON.stringify(left.visualAnchors) === JSON.stringify(right.visualAnchors);
}

export function studioComicWorldDraftContent(place: StudioComicWorldPlace): string {
  return JSON.stringify({ name: place.name, description: place.description, aliases: place.aliases, visualAnchors: place.visualAnchors,
    referenceImage: place.referenceImage, active: place.active, locked: place.locked, rightsStatus: place.rightsStatus,
    canSendToExternalProvider: place.canSendToExternalProvider });
}

/** 현재 선택 그림만 가져온다. 다른 후보를 추측하거나 원본 컷·승인 상태를 바꾸지 않는다. */
export function studioComicWorldDraftFromScene(scene: ScenarioPreviewItem, index: number): StudioComicWorldDraftSource | null {
  const selected = scene.selectedImageCandidateId
    ? scene.imageCandidates?.filter(candidate => candidate.id === scene.selectedImageCandidateId) : undefined;
  const image = scene.selectedImageCandidateId ? selected?.length === 1 && selected[0]?.imageDataUrl === scene.imageDataUrl ? selected[0].imageDataUrl : null : scene.imageDataUrl;
  if (!image || !isAllowedImageDataUrl(image)) return null;
  const snapshot = scene.worldPlaceSnapshot;
  const accountSnapshot = snapshot && "ownerId" in snapshot ? snapshot : undefined;
  return { id: `panel:${index}:${scene.selectedImageCandidateId ?? "current"}`, name: scene.continuity?.location ?? "",
    description: snapshot?.description ?? scene.imagePrompt,
    originalText: scene.sourceScript?.text ?? [scene.summary, scene.imagePrompt, scene.dialogue].filter(Boolean).join("\n\n"),
    referenceImage: image, aliases: accountSnapshot?.aliases, visualAnchors: accountSnapshot?.visualAnchors };
}
