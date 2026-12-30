import { describe, expect, it } from "vitest";

import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dSceneDocument, STUDIO_BG3D_GLB_MIME,
} from "../contracts/studio-bg3d-scene-document";
import type { StudioShared3dHeldArtwork } from "../contracts/studio-shared-3d-stage-collection-normalize";
import { createStudioVrmSceneDocument, normalizeStudioVrmSceneDocument } from "../contracts/studio-vrm-scene-document";
import type { PageState } from "../project/page-state";
import type { ImageEl } from "../studio-element-model";
import { createPropInstance, serializeVrmProps } from "../vrm/studio-vrm-props";
import { createStudioShared3dSceneSessionFromElements } from "../workspace/shared-3d-scene-bridge";
import { planStudioShared3dStageCollectionUpsert } from "../workspace/shared-3d-stage-collection";
import { createStudioShared3dStageDocument } from "../workspace/shared-3d-stage-document";
import { beginStageCharacterEdit, checkStageCharacterCapture, type CharacterEditOwner } from "./studio-character-stage-edit";
import { createStudioShared3dSceneSessionForStage } from "./studio-shared-3d-stage-session";

const held: StudioShared3dHeldArtwork = { propNodeId: "card", hash: `sha256:${"d".repeat(64)}`, side: "right" };
const documentId = "character:page/lead";
const drawing = { ...createStudioVrmSceneDocument(), characterDocumentId: documentId };
const scene = normalizeStudioBg3dSceneDocument({
  ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  nodes: [{
    id: held.propNodeId, kind: "model", name: "카드", attachmentId: "card-glb", visible: true, locked: false,
    castsShadow: true, receivesShadow: true, parentId: null,
    transform: { position: [0, 0, 1], rotation: [0, 0, 0], scale: [1, 1, 1] },
  }],
  attachments: [{
    id: "card-glb", name: "카드.glb", byteSize: 2048, mime: STUDIO_BG3D_GLB_MIME, hash: held.hash,
    source: "local-library", metricPolicy: "authored-metres", rights: { status: "owned", commercialUse: true, attributionRequired: false },
    generic3dWorkflow: { version: 1, classification: "prop", sourceFormat: "glb" },
  }],
});

function layer(id: string): ImageEl {
  return { type: "image", id, x: 0, y: 0, width: 128, height: 256, rotation: 0, src: "data:image/png;base64,Y29sb3I=" };
}

type Owner = "lead" | "guest" | null;
function fixture(first: Owner, second: Owner, side: StudioShared3dHeldArtwork["side"] = "right") {
  const elements: ImageEl[] = [
    { ...layer("lead"), vrmScene: drawing },
    { ...layer("guest"), vrmScene: { ...drawing, characterDocumentId: "character:page/guest" } },
    { ...layer("close"), bg3dLtBundleId: "close", bg3dScene: scene },
    { ...layer("wide"), bg3dLtBundleId: "wide", bg3dScene: scene },
  ];
  const page: PageState = { id: "page", bg: "#fff", bgGrad: null, canvasH: 1080, elements };
  const actors = createStudioShared3dSceneSessionFromElements(elements).characters;
  for (const [bundle, holder] of [["close", first], ["wide", second]] as const) {
    const stage = createStudioShared3dStageDocument({ backgroundBundleId: bundle, elements });
    if (!stage) throw new Error("장면이 없습니다.");
    const plan = planStudioShared3dStageCollectionUpsert({
      stage, value: page.shared3dStage, elements,
      placementCaptures: actors.map(actor => ({
        elementId: actor.elementId, expectedRuntimeKey: actor.runtimeKey, transform: actor.stageTransform,
        ...(holder === actor.elementId ? { heldArtwork: { ...held, side } } : {}),
      })),
    });
    if (!plan?.nextState) throw new Error("배역을 연결하지 못했습니다.");
    page.shared3dStage = plan.nextState;
  }
  const ticket = { workId: null, authScopeKey: "author", accessGeneration: 2, documentGeneration: 3 };
  const owner: CharacterEditOwner = {
    page, currentPageId: page.id, reviewBound: false, enabled: true, scope: "author-page",
    authority: { locked: false, capture: () => ticket, isCurrent: value => value === ticket },
    modules: { createStudioShared3dSceneSessionFromElements, createStudioShared3dSceneSessionForStage },
  };
  const actor = createStudioShared3dSceneSessionForStage(page.shared3dStage, elements, "close")
    .characters.find(character => character.elementId === "lead");
  if (!actor) throw new Error("원고 인물을 찾을 수 없습니다.");
  const edit = beginStageCharacterEdit(owner, actor, "close", scene);
  if (typeof edit === "string") throw new Error("저장한 컷의 원본 편집을 시작할 수 없습니다.");
  return { actor, owner, page, edit };
}

function withProp(id: "smartphone" | "book") {
  const item = createPropInstance(id, "prop-" + id);
  if (!item?.rig) throw new Error("손 소품이 없습니다.");
  if (id === "book") item.rig = {
    ...item.rig, secondary: { enabled: true, anchorId: "secondary", bone: "rightHand", influence: 0.65 },
  };
  return normalizeStudioVrmSceneDocument({ ...drawing, props: serializeVrmProps([item]) });
}

describe("장면에서 원고 인물 편집으로 전환", () => {
  it("현재 컷에 적용하지 않은 결합·교체·해제는 같은 구도와 배치에서도 원본 편집으로 버리지 않는다", () => {
    const { owner, actor } = fixture("lead", null);
    for (const heldArtwork of [
      null, undefined, { ...held, side: "left" as const }, { ...held, propNodeId: "replacement" },
      { ...held, hash: `sha256:${"a".repeat(64)}` as const },
    ]) {
      expect(beginStageCharacterEdit(owner, { ...actor, heldArtwork }, "close", scene)).toBe("placement");
    }
    const free = fixture(null, null);
    expect(beginStageCharacterEdit(free.owner, { ...free.actor, heldArtwork: held }, "close", scene)).toBe("placement");
  });

  it.each(["smartphone", "book"] as const)("다른 컷에서 같은 인물의 오른손이 차 있으면 %s의 주손과 보조 손을 모두 보호한다", id => {
    const { owner, edit, page } = fixture("guest", "lead");
    const before = JSON.stringify(page);
    const next = withProp(id);
    const linked = createStudioShared3dSceneSessionFromElements([{ id: "lead", type: "image", vrmScene: next }]).characters[0];
    expect(linked?.compatibility.previewOmissions).toEqual([]);
    expect(linked?.compatibility.appearanceProjection.handProps).toMatchObject({
      status: "supported", props: [id === "book" ? { bone: "leftHand", secondaryHand: { bone: "rightHand" } } : { bone: "rightHand" }],
    });
    expect(checkStageCharacterCapture(owner, edit, next, documentId)).toBe("unsupported");
    expect(checkStageCharacterCapture(owner, edit, drawing, documentId)).toBeNull();
    expect(JSON.stringify(page)).toBe(before);
  });

  it("다른 배역의 연결을 보존하고 같은 배역의 비어 있는 손과 동작은 편집한다", () => {
    for (const state of [fixture("guest", "guest"), fixture("lead", null, "left")]) {
      const before = JSON.stringify(state.page);
      const pose = { ...drawing, pose: { ...drawing.pose, bodyRotationY: 0.7 } };
      expect(checkStageCharacterCapture(state.owner, state.edit, pose, documentId)).toBeNull();
      expect(checkStageCharacterCapture(state.owner, state.edit, withProp("smartphone"), documentId)).toBeNull();
      expect(JSON.stringify(state.page)).toBe(before);
    }
  });
});
