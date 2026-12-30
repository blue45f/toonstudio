import { isStudioVrmCharacterDocumentId } from "@toonstudio/contracts/studio-vrm-scene-fields";

import { freeStageActorHand, sameStageHeldArtwork } from "../contracts/studio-shared-3d-actor-hands";
import {
  findStudioShared3dStageEntryByBundleId, resolveStudioShared3dStageCollectionForBundle,
} from "../contracts/studio-shared-3d-stage-collection-eager-ops";
import { migrateStudioShared3dStageCollectionDocument } from "../contracts/studio-shared-3d-stage-collection-normalize";
import { isEffectivelyLocked } from "../layer/layers";
import { isPageReviewLocked } from "../studio-page-review";
import { hashStudioShared3dStageBackground } from "../workspace/shared-3d-stage-document";
import { studioShared3dCharacterStageTransformHash } from "../workspace/shared-3d-scene-runtime";
import { resolveExactStudioShared3dCharacterIdentity } from "./studio-shared-3d-character-identity";

import type { StudioBg3dSceneDocument } from "../contracts/studio-bg3d-scene-document";
import type { StudioVrmSceneDocument } from "../contracts/studio-vrm-scene-document";
import type { PageState } from "../project/page-state";
import type { StudioLocalToolImportAuthority } from "../toolchain/studio-local-tool-import-authority";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import type { StudioShared3dSceneSessionModules } from "./studio-shared-3d-scene-session-loader";

export type StageEditIssue = "locked" | "source" | "placement" | "unsupported";
export type EditStageCharacter = (actor: StudioShared3dCharacterSource, focus?: "hand-pose") => StageEditIssue | null;

export interface CharacterStageReturn {
  /** 선택한 인물을 열 때의 도구만 지정한다. 원고나 작업실의 저장 상태를 바꾸지 않는다. */
  readonly focus?: "hand-pose";
  /** 작업실의 캐릭터 문서를 저장하기 전에도 원고와 새 캡처를 대조한다. */
  readonly check: (scene: StudioVrmSceneDocument, documentId?: string) => string | null;
}

export interface CharacterEditOwner {
  readonly scope: string;
  readonly page?: PageState;
  readonly currentPageId: string;
  readonly authority: StudioLocalToolImportAuthority | null;
  readonly reviewBound: boolean;
  readonly enabled: boolean;
  readonly modules: StudioShared3dSceneSessionModules | null;
}

/** 편집기를 오가는 한 번의 요청에만 쓴다. URL·원고·장면 저장 형식에 추가하지 않는다. */
export interface CharacterStageEdit {
  readonly focus?: CharacterStageReturn["focus"];
  readonly scope: string;
  readonly ticket: StudioEditorMutationTicket;
  readonly pageId: string;
  readonly backgroundId: string;
  readonly bundleId: string;
  readonly stage: string;
  readonly source: StudioShared3dCharacterSource;
  readonly documentId: string;
  readonly src: string;
}

export function beginStageCharacterEdit(
  owner: CharacterEditOwner, source: StudioShared3dCharacterSource,
  bundleId: string | null, scene?: StudioBg3dSceneDocument,
): CharacterStageEdit | StageEditIssue {
  const { authority, page, scope } = owner;
  if (!authority || authority.locked || source.locked) return "locked";
  const documentId = source.scene.characterDocumentId;
  if (!isStudioVrmCharacterDocumentId(documentId) || source.compatibility.previewOmissions.length) return "unsupported";
  if (!bundleId || !scene || !page || !owner.modules) return "source";
  const stage = findStudioShared3dStageEntryByBundleId(page.shared3dStage, bundleId);
  const background = page.elements.find(el => el.type === "image" && el.bg3dScene && el.bg3dLtBundleId === bundleId);
  const actor = page.elements.find(el => el.id === source.elementId);
  if (!stage || !background || actor?.type !== "image" || !actor.src
    || hashStudioShared3dStageBackground(scene) !== stage.background.sourceHash) return "source";
  const link = stage.characters.find(c => c.elementId === source.elementId);
  if (!link?.placement || studioShared3dCharacterStageTransformHash(link.placement) !== source.placementHash
    || !sameStageHeldArtwork(source.heldArtwork, link.heldArtwork)) return "placement";
  const edit = { scope, ticket: authority.capture(), pageId: page.id, backgroundId: background.id,
    bundleId, stage: JSON.stringify(stage), source, documentId, src: actor.src };
  return checkStageCharacterEdit(owner, edit) ?? edit;
}

/** 원고 변경 권한과 배경·배역의 세대를 저장 직전 다시 확인한다. */
export function checkStageCharacterEdit(owner: CharacterEditOwner, edit: CharacterStageEdit): StageEditIssue | null {
  const { authority, page } = owner;
  if (!owner.enabled || !page || page.id !== edit.pageId || owner.currentPageId !== page.id
    || owner.scope !== edit.scope || !authority || authority.locked || !authority.isCurrent(edit.ticket)
    || ((owner.reviewBound || edit.ticket.workId !== null) && isPageReviewLocked(page.review))) return "locked";
  const actor = page.elements.find(el => el.id === edit.source.elementId);
  const background = page.elements.find(el => el.id === edit.backgroundId);
  if (actor?.type !== "image" || !actor.vrmScene || actor.src !== edit.src || background?.type !== "image"
    || background.bg3dLtBundleId !== edit.bundleId || !background.bg3dScene) return "source";
  if (isEffectivelyLocked(actor, page.groups ?? []) || isEffectivelyLocked(background, page.groups ?? [])) return "locked";
  const stage = findStudioShared3dStageEntryByBundleId(page.shared3dStage, edit.bundleId);
  if (JSON.stringify(stage) !== edit.stage) return "source";
  const resolution = resolveStudioShared3dStageCollectionForBundle(page.shared3dStage, page.elements, edit.bundleId);
  if (resolution.phase !== "ready" || resolution.backgroundElementId !== edit.backgroundId
    || !resolution.linkedCharacterElementIds.includes(actor.id)) return "source";
  const identity = resolveExactStudioShared3dCharacterIdentity(page.elements, actor.id);
  return identity?.runtimeKey === edit.source.runtimeKey && identity.modelRuntimeKey === edit.source.modelRuntimeKey
    && identity.scene.characterDocumentId === edit.documentId ? null : "source";
}

export function checkStageCharacterCapture(
  owner: CharacterEditOwner, edit: CharacterStageEdit, scene: StudioVrmSceneDocument, documentId?: string,
): StageEditIssue | null {
  const issue = checkStageCharacterEdit(owner, edit);
  if (issue) return issue;
  if (documentId !== edit.documentId || !owner.modules
    || (scene.characterDocumentId !== undefined && scene.characterDocumentId !== edit.documentId)) return "source";
  // 배경을 열 때 이미 불러온 정식 호환성 판정을 사용한다. 설정을 제거하거나 다른 인물로 바꾸지 않는다.
  const next = owner.modules.createStudioShared3dSceneSessionFromElements([{
    id: edit.source.elementId, type: "image", vrmScene: { ...scene, characterDocumentId: documentId },
  }]).characters[0];
  if (!next || next.modelRuntimeKey !== edit.source.modelRuntimeKey) return "source";
  if (next.compatibility.previewOmissions.length) return "unsupported";
  // 원고 소품은 같은 배역을 쓰는 모든 컷에 반영된다. 컷에서만 쥔 원화와 주손·보조 손이 겹치면 덮지 않는다.
  if (next.compatibility.appearanceProjection.handProps.status !== "empty") {
    const collection = migrateStudioShared3dStageCollectionDocument(owner.page?.shared3dStage);
    if (!collection) return "source";
    if (collection.stages.some(stage => stage.characters.some(link =>
      link.elementId === next.elementId && link.modelRuntimeKey === next.modelRuntimeKey
      && link.heldArtwork && !freeStageActorHand(next, link.heldArtwork.side)))) return "unsupported";
  }
  return null;
}
