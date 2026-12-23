import "./story-native-stage-i18n";
import { translateNow as t } from "@/shared/lib/i18n";
import { z } from "zod";
import { planStudioBg3dRealtimeMergedApply } from "../../bg3d/studio-bg3d-lt-apply";
import { studioPageCanvasWidth } from "../../canvas/studio-page-canvas-size";
import { createStudioShared3dSceneSession } from "../../workspace/shared-3d-scene-bridge";
import { findStudioShared3dStageEntryByBundleId, resolveStudioShared3dStageCollectionForBundle } from "../../workspace/shared-3d-stage-collection";
import { parseStoryNativeStageCapture, storyNativeStageScopeSchema } from "./story-native-stage-capture";
import { storyNativeStageReferenceSchema } from "./story-native-stage-reference";
import type { El } from "../../studio-element-model";
import type { PageState } from "../../project/page-state";
import type { StudioBackground3DInsertResult } from "../../scene-3d/studio-3d-insert-contract";
import type { StoryNativeStageSnapshot } from "./story-native-stage-capture";
import type { StoryNativeStageReference, StoryNativeStageScope } from "./story-native-stage-reference";

const id = z.string().min(1).max(256);
const receiptActor = z.object({
  sourceElementId: id, pageElementId: id, label: z.string().min(1).max(160),
  width: z.number().int().positive().max(8192), height: z.number().int().positive().max(8192),
});
const receiptSchema = z.object({
  kind: z.literal("toonstudio.story-native-stage-page-receipt"), version: z.literal(1),
  reference: storyNativeStageReferenceSchema, scope: storyNativeStageScopeSchema,
  pageId: id, anchorId: id, bundleId: id, createdAtIso: z.string().datetime(),
  actors: z.tuple([receiptActor, receiptActor]),
}).strict();

/**
 * 원고의 기존 단일 apply 콜백 안에서 호출하는 순수 계획이다.
 * 전체 PNG와 정본 BG3D/VRM·숨김 영수증을 네이티브 병합 계획으로 함께 만든다.
 */
export function materializeStoryNativeStagePage(input: {
  readonly page: PageState;
  readonly snapshot: StoryNativeStageSnapshot;
  readonly imageElementId: string;
}): PageState {
  const { page, imageElementId } = input;
  const { record, reference } = parseStoryNativeStageCapture(input.snapshot.record, input.snapshot.record.scope, input.snapshot.reference);
  const image = page.elements.find((element) => element.id === imageElementId);
  if (!image || image.type !== "image" || image.src !== record.composite.dataUrl || image.bg3dScene || image.vrmScene
    || page.elements.filter(({ id: elementId }) => elementId === imageElementId).length !== 1) {
    throw new Error(t("storyNativeStage.error.changedNativeImage"));
  }
  const bundleId = `${page.id}-native-bg`;
  const groupId = `${page.id}-native-group`;
  const receiptId = `${page.id}-native-stage-receipt`;
  const mapping = record.actors.map((actor, index) => ({
    sourceElementId: actor.elementId, pageElementId: `${page.id}-native-actor-${index + 1}`,
    label: actor.label, width: actor.preview.width, height: actor.preview.height,
  }));
  const reserved = [bundleId, groupId, receiptId, ...mapping.map(({ pageElementId }) => pageElementId)];
  if (reserved.some((value) => value.length > 256)
    || page.elements.some((element) => reserved.includes(element.id))
    || page.groups?.some((group) => reserved.includes(group.id))) throw new Error(t("storyNativeStage.error.duplicateLayerId"));
  const actors: El[] = record.actors.map((actor, index) => {
    const mapped = mapping[index];
    if (!mapped) throw new Error(t("storyNativeStage.error.missingCharacterLayerLink"));
    return { id: mapped.pageElementId, type: "image", src: actor.preview.dataUrl,
      x: 0, y: 0, width: actor.preview.width, height: actor.preview.height, rotation: 0,
      name: actor.label, vrmScene: actor.scene, hidden: false, noClip: true };
  });
  const session = createStudioShared3dSceneSession(record.actors.map((actor, index) => {
    const mapped = mapping[index];
    if (!mapped) throw new Error(t("storyNativeStage.error.missingCharacterSourceLink"));
    return { elementId: mapped.pageElementId, label: actor.label, scene: actor.scene };
  }));
  if (session.characters.length !== 2) throw new Error(t("storyNativeStage.error.createCharacters"));
  const placements = mapping.map((mapped) => {
    const original = record.placements.find(({ elementId }) => elementId === mapped.sourceElementId);
    const source = session.characters.find(({ elementId }) => elementId === mapped.pageElementId);
    if (!original || !source) throw new Error(t("storyNativeStage.error.mapPlacement"));
    return { elementId: source.elementId, expectedRuntimeKey: source.runtimeKey, transform: original.transform };
  });
  const result: StudioBackground3DInsertResult = {
    kind: "separated", width: record.composite.width, height: record.composite.height,
    compositePngDataUrl: record.composite.dataUrl, bg3dScene: record.background,
    // 일반 네이티브 병합 계획이 전체 이미지를 한 앵커에 보관한다. 분리 패스를 새로 생성하지 않는다.
    layers: [{ role: "main-line", pngDataUrl: record.composite.dataUrl, width: record.composite.width, height: record.composite.height }],
    perspectiveGuides: [], sharedStageMutation: { kind: "connect" },
    linkedCharacterCapture: { kind: "full-fidelity-linked-vrm-capture", elementIds: placements.map(({ elementId }) => elementId), stagePlacements: placements },
  };
  const plan = planStudioBg3dRealtimeMergedApply({
    result, elements: [...page.elements.filter(({ id: elementId }) => elementId !== imageElementId), ...actors],
    groups: page.groups ?? [], shared3dStage: page.shared3dStage, targetElementId: undefined,
    canvasWidth: studioPageCanvasWidth(page), canvasHeight: page.canvasH, newElementId: imageElementId, allocatedBundleId: bundleId, allocatedGroupId: groupId, dccSource: null,
  });
  if (!plan.ok || !plan.nextShared3dStage) throw new Error(t("storyNativeStage.error.connectStage"));
  const receipt = receiptSchema.parse({ kind: "toonstudio.story-native-stage-page-receipt", version: 1,
    reference, scope: record.scope, pageId: page.id, anchorId: plan.anchorElementId, bundleId: plan.bundleId,
    createdAtIso: record.createdAtIso, actors: mapping });
  const plannedElements = plan.nextElements.map((element): El => element.id === plan.anchorElementId && element.type === "image"
    ? { ...element, x: image.x, y: image.y, width: image.width, height: image.height, rotation: image.rotation,
      frameClipId: image.frameClipId, noClip: image.noClip, name: t("storyNativeStage.sharedScene") }
    : element);
  const anchor = plannedElements.find(({ id: elementId }) => elementId === plan.anchorElementId);
  if (!anchor || anchor.type !== "image") throw new Error(t("storyNativeStage.error.createAnchor"));
  const nextElements = plannedElements.filter(({ id: elementId }) => elementId !== plan.anchorElementId);
  // 네이티브 계획은 새 레이어를 끝에 붙인다. 원래 이미지 순서를 유지해야 말풍선·효과를 가리지 않는다.
  nextElements.splice(page.elements.findIndex(({ id: elementId }) => elementId === imageElementId), 0, anchor);
  nextElements.push({ id: receiptId, type: "text", text: JSON.stringify(receipt), x: 24, y: 24,
    width: 480, fontSize: 14, fill: "#111111", rotation: 0, hidden: true, name: t("storyNativeStage.recoveryReceipt") });
  const next: PageState = { ...page, elements: nextElements, groups: [...plan.nextGroups], shared3dStage: plan.nextShared3dStage };
  // 영수증만 있고 실제 정본 연결이 빠진 결과는 한 번의 원고 명령에도 들어가지 못한다.
  recoverStoryNativeStageFromPage(next, record.scope, reference);
  return next;
}

/** OPFS 기록이 없을 때 원고의 실제 앵커·VRM·SharedStage로만 원본을 복구한다. */
export function storyNativeStagePageHasReceipt(page: PageState, reference: StoryNativeStageReference): boolean {
  const element = page.elements.find(({ id: elementId }) => elementId === `${page.id}-native-stage-receipt`);
  if (!element || element.type !== "text" || element.text.length > 16_384) return false;
  try {
    const parsed = receiptSchema.safeParse(JSON.parse(element.text));
    return parsed.success && parsed.data.reference.captureId === reference.captureId && parsed.data.reference.recordHash === reference.recordHash;
  } catch { return false; }
}

/** 메타데이터만으로 성공하지 않고 모든 실제 장면·이미지·배치와 영수증을 다시 대조한다. */
export function recoverStoryNativeStageFromPage(page: PageState, scope: StoryNativeStageScope, reference: StoryNativeStageReference): StoryNativeStageSnapshot {
  const candidates = page.elements.filter(({ id: elementId }) => elementId === `${page.id}-native-stage-receipt`);
  const metadata = candidates[0];
  if (candidates.length !== 1 || !metadata || metadata.type !== "text" || metadata.text.length > 16_384) throw new Error(t("storyNativeStage.error.missingRecoveryReceipt"));
  const receipt = receiptSchema.parse(JSON.parse(metadata.text));
  if (receipt.pageId !== page.id || JSON.stringify(receipt.reference) !== JSON.stringify(storyNativeStageReferenceSchema.parse(reference))) {
    throw new Error(t("storyNativeStage.error.changedRecoveryReceipt"));
  }
  const anchor = page.elements.find(({ id: elementId }) => elementId === receipt.anchorId);
  const stage = findStudioShared3dStageEntryByBundleId(page.shared3dStage, receipt.bundleId);
  const resolution = resolveStudioShared3dStageCollectionForBundle(page.shared3dStage, page.elements, receipt.bundleId);
  if (!anchor || anchor.type !== "image" || !anchor.bg3dScene || anchor.bg3dLtBundleId !== receipt.bundleId
    || !stage || resolution.phase !== "ready" || stage.characters.length !== 2
    || resolution.backgroundElementId !== anchor.id) throw new Error(t("storyNativeStage.error.changedNativeStage"));
  const actors = receipt.actors.map((mapped) => {
    const elements = page.elements.filter(({ id: elementId }) => elementId === mapped.pageElementId);
    const element = elements[0];
    if (elements.length !== 1 || !element || element.type !== "image" || !element.vrmScene) throw new Error(t("storyNativeStage.error.missingRecoveryCharacter"));
    return { elementId: mapped.sourceElementId, label: mapped.label, scene: element.vrmScene,
      preview: { dataUrl: element.src, width: mapped.width, height: mapped.height } };
  });
  const session = createStudioShared3dSceneSession(actors);
  const placements = receipt.actors.map((mapped) => {
    const instance = stage.characters.find(({ elementId }) => elementId === mapped.pageElementId);
    const source = session.characters.find(({ elementId }) => elementId === mapped.sourceElementId);
    if (!instance?.placement || !source) throw new Error(t("storyNativeStage.error.missingRecoveryPlacement"));
    return { elementId: mapped.sourceElementId, expectedRuntimeKey: source.runtimeKey, transform: instance.placement };
  });
  return parseStoryNativeStageCapture({ kind: "toonstudio.story-native-stage-capture", version: 1,
    captureId: receipt.reference.captureId, scope: receipt.scope, createdAtIso: receipt.createdAtIso,
    actors, placements, background: anchor.bg3dScene,
    composite: { dataUrl: anchor.src, width: receipt.reference.width, height: receipt.reference.height },
  }, scope, reference);
}
