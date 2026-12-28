import { describe, expect, it } from "vitest";

import { resolveStudioScene3dLinkedLayerEditSource } from "../contracts/studio-scene3d-linked-layer-source";
import { resolveStudioBg3dHistoryTarget, studioBg3dLayerEditSource } from "../studio-cuttoon-editor/runtime/studio-bg3d-layer-resume";
import type { El, ImageEl } from "../studio-element-model";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { ensureStudioLinked3dRenderShot } from "../workspace/linked-3d-render-document";
import { createStudioLinked3dRenderPageFixture } from "../workspace/linked-3d-render-test-fixture";
import { createStudioShared3dSceneSessionFromElements } from "../workspace/shared-3d-scene-bridge";
import { planStudioShared3dStageCollectionUpsert } from "../workspace/shared-3d-stage-collection";
import { createStudioShared3dStageDocument } from "../workspace/shared-3d-stage-document";
import { planStudioBg3dRealtimeMergedApply } from "./studio-bg3d-lt-apply";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

const png = "data:image/png;base64,AA==";
const scene = normalizeStudioBg3dSceneDocument({
  ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  camera: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, fovDegrees: 63 },
});

function mixedPage() {
  const page = createStudioLinked3dRenderPageFixture();
  const first = page.elements[0];
  const actor: ImageEl = {
    type: "image", id: "actor", x: 10, y: 20, width: 30, height: 60, rotation: 0, src: png,
    vrmScene: createStudioVrmSceneDocument(),
  };
  const source = createStudioShared3dSceneSessionFromElements([actor]).characters[0];
  if (!source || first?.type !== "image" || !first.bg3dScene || !page.linked3dRender) throw new Error("원본 컷과 인물이 필요합니다.");
  const plan = planStudioBg3dRealtimeMergedApply({
    elements: [...page.elements, actor], groups: page.groups ?? [], shared3dStage: page.shared3dStage,
    targetElementId: undefined, newElementId: "merged", allocatedBundleId: "second", allocatedGroupId: "second-group",
    canvasWidth: 800, canvasHeight: 1080, dccSource: null,
    result: {
      kind: "separated", width: 800, height: 450, bg3dScene: scene, perspectiveGuides: [],
      layers: [{ role: "color", width: 800, height: 450, pngDataUrl: png }], compositePngDataUrl: png,
      sharedStageMutation: { kind: "connect" },
      linkedCharacterCapture: {
        kind: "full-fidelity-linked-vrm-capture", elementIds: [source.elementId],
        stagePlacements: [{ elementId: source.elementId, expectedRuntimeKey: source.runtimeKey, transform: source.stageTransform }],
      },
    },
  });
  if (!plan.ok || !plan.nextShared3dStage) throw new Error("병합 컷을 추가하지 못했습니다.");
  const anchor = plan.nextElements.find((element) => element.id === plan.anchorElementId);
  if (anchor?.type !== "image") throw new Error("병합 원본이 필요합니다.");
  const saved = {
    ...page, elements: [...plan.nextElements], groups: [...plan.nextGroups],
    shared3dStage: plan.nextShared3dStage, linked3dRender: page.linked3dRender,
  };
  return { saved, first, anchor, bundleId: plan.bundleId, actor };
}

describe("선화가 연결된 페이지에서 별도로 저장한 3D 컷 재개방", () => {
  it("실시간 병합 컷의 인물과 구도를 원본 컷과 구별하며 독립 편집을 요청한 경우에만 연다", () => {
    const { saved, anchor, first, bundleId, actor } = mixedPage();
    const request = { scope: "작업실", pageId: saved.id, layerId: anchor.id };
    const restored = resolveStudioBg3dHistoryTarget(request, request.scope, [structuredClone(saved)], false, true);
    expect(restored?.source.scene).toEqual(scene);
    expect(Object.isFrozen(restored?.source.scene?.camera)).toBe(true);
    expect(saved.shared3dStage.stages.find((entry) => entry.background.bundleId === bundleId)?.characters)
      .toMatchObject([{ elementId: actor.id }]);
    expect(studioBg3dLayerEditSource(first, saved, saved.elements)?.scene).toEqual(first.bg3dScene);
    expect(resolveStudioScene3dLinkedLayerEditSource({ ...saved, bundleId })).toBeNull();
  });

  it("인물 누락, 중복 앵커, 원본이 다른 장면, 끊긴 선화와 고아 CAS를 거부한다", () => {
    const { saved, first, anchor, actor } = mixedPage();
    const open = (elements: El[]) => studioBg3dLayerEditSource(anchor, saved, elements);
    const replace = (patch: Partial<ImageEl>) => saved.elements.map((el) => el.id === anchor.id ? { ...anchor, ...patch } : el);
    expect(open(saved.elements.filter((el) => el.id !== actor.id))).toBeNull();
    expect(open([...saved.elements, { ...anchor, id: "duplicate" }])).toBeNull();
    expect(open(replace({ bg3dScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT }))).toBeNull();
    expect(open(replace({ src: first.src }))).toBeNull();
    expect(open(replace({ src: "data:image/png;base64,abc" }))).toBeNull();
    expect(open(replace({ bg3dLtRenderMode: "separated" }))).toBeNull();
    expect(open(replace({ bg3dLtRole: "color" }))).toBeNull();
    expect(open(replace({ width: 0 }))).toBeNull();
    expect(open([...saved.elements, { ...actor, id: "orphan", src: first.src }])).toBeNull();
    const broken = saved.elements.map((el) => el.id === first.id ? { ...first, src: png } : el);
    expect(open(broken)).toBeNull();
    expect(studioBg3dLayerEditSource(first, saved, broken)).toBeNull();
  });

  it.each(["color", "tone"] as const)("%s 한 장은 선을 끄고 저장한 동일 구도의 출력만 연다", (role) => {
    const page = createStudioLinked3dRenderPageFixture();
    const first = page.elements[0];
    if (first?.type !== "image") throw new Error("원본 배경이 필요합니다.");
    const open = (lineEnabled: boolean, captureShot: boolean, wrongRole = false) => {
      const output = {
        ...scene.output,
        line: { ...scene.output.line, enabled: lineEnabled, strength: 1 },
        tone: { ...scene.output.tone, mode: role === "color" ? "flat" : "screentone", type: role === "color" ? "color" : "pattern", opacity: 1 },
      };
      const view = normalizeStudioBg3dSceneDocument({ ...scene, output });
      const shot = captureShot ? ensureStudioLinked3dRenderShot(view, { allowCreate: true }) : view;
      if (!shot) throw new Error("구도를 저장할 수 없습니다.");
      const image: ImageEl = {
        ...first, id: "fill", groupId: "fill-group", src: png, bg3dLtBundleId: "fill-bundle", bg3dScene: shot,
        bg3dLtRenderMode: "separated", bg3dLtRole: wrongRole ? (role === "color" ? "tone" : "color") : role,
      };
      const elements = [...page.elements, image];
      const stage = createStudioShared3dStageDocument({ backgroundBundleId: "fill-bundle", elements, capturePolicy: "background-only" });
      if (!stage) throw new Error("배경 전용 무대를 만들 수 없습니다.");
      const shared3dStage = planStudioShared3dStageCollectionUpsert({ value: page.shared3dStage, stage, elements })?.nextState;
      if (!shared3dStage) throw new Error("배경 전용 무대를 추가할 수 없습니다.");
      return studioBg3dLayerEditSource(image, { ...page, shared3dStage }, elements);
    };
    expect(open(false, true)?.scene?.camera).toEqual(scene.camera);
    expect(open(true, true)).toBeNull();
    expect(open(false, false)).toBeNull();
    expect(open(false, true, true)).toBeNull();
  });
});
