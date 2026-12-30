import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { createStudioShared3dSceneSessionFromElements } from "../workspace/shared-3d-scene-bridge";
import {
  migrateStudioShared3dStageCollectionDocument,
  parseStudioShared3dStageCollectionDocument,
  resolveStudioShared3dStageCollectionForBundle,
  serializeStudioShared3dStageCollectionDocument,
  studioShared3dStageEntryAsDocument,
} from "../workspace/shared-3d-stage-collection";
import { createStudioShared3dSceneSessionForStage } from "../runtime-leaves/studio-shared-3d-stage-session";
import { resolveStudioBg3dHistoryTarget } from "../studio-cuttoon-editor/runtime/studio-bg3d-layer-resume";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";

import { planStudioBg3dRealtimeMergedApply } from "./studio-bg3d-lt-apply";
import { planStudioBg3dLtLayers } from "./studio-bg3d-lt-layer-plan";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { createStudioBg3dLinkedCharacterCapture } from "./studio-bg3d-shared-stage-projection";

import type { StudioBackground3DInsertResult } from "../scene-3d/studio-3d-insert-contract";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import { planStudioBg3dCutCopy } from "./studio-bg3d-panel-copy";

// applyBg3dRenderedImage 본문은 래칫 분리로 어댑터가 소유한다 — 본문 단언은 어댑터를 대상으로 한다.
const bg3dInsertAdapterSource = readFileSync(
  new URL("../studio-cuttoon-editor/studio-cuttoon-bg3d-insert.ts", import.meta.url),
  "utf8",
);
const VALID_COLOR_PNG = "data:image/png;base64,Y29sb3I=";
const VALID_COMPOSITE_PNG = "data:image/png;base64,Y29tcG9zaXRl";
const VALID_UPDATED_PNG = "data:image/png;base64,dXBkYXRlZA==";
const VALID_LINE_PNG = "data:image/png;base64,bGluZQ==";

function applyBg3dRenderedImageBody(): string {
  const start = bg3dInsertAdapterSource.indexOf("async function applyBg3dRenderedImage(");
  expect(start).toBeGreaterThanOrEqual(0);
  return bg3dInsertAdapterSource.slice(start);
}

function characterElement(): Extract<El, { type: "image" }> {
  return {
    id: "character-1",
    type: "image",
    src: "data:image/png;base64,character",
    x: 100,
    y: 120,
    width: 320,
    height: 640,
    rotation: 0,
    name: "주인공",
    vrmScene: createStudioVrmSceneDocument(),
  };
}

function rasterImage(id: string, src: string): Extract<El, { type: "image" }> {
  return {
    id,
    type: "image",
    src,
    x: 0,
    y: 270,
    width: 960,
    height: 540,
    rotation: 0,
  };
}

type SharedCharacterSource = ReturnType<
  typeof createStudioShared3dSceneSessionFromElements
>["characters"][number];

function insertResult(input: {
  readonly mutation: "connect" | "refresh" | "background-only" | "unlink";
  readonly source?: SharedCharacterSource;
  readonly png?: string;
}): StudioBackground3DInsertResult {
  return {
    kind: "separated",
    width: 960,
    height: 540,
    layers: [{
      role: "color",
      pngDataUrl: input.png ?? VALID_COLOR_PNG,
      width: 960,
      height: 540,
    }],
    compositePngDataUrl: input.png ?? VALID_COMPOSITE_PNG,
    perspectiveGuides: [],
    bg3dScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    sharedStageMutation: { kind: input.mutation },
    ...(input.source && input.mutation !== "background-only" && input.mutation !== "unlink"
      ? {
          linkedCharacterCapture: {
            kind: "full-fidelity-linked-vrm-capture" as const,
            elementIds: [input.source.elementId],
            stagePlacements: [{
              elementId: input.source.elementId,
              expectedRuntimeKey: input.source.runtimeKey,
              transform: input.source.stageTransform,
            }],
          },
        }
      : {}),
  };
}

function planConnectedInsert() {
  const character = characterElement();
  const source = createStudioShared3dSceneSessionFromElements([character]).characters[0]!;
  const plan = planStudioBg3dRealtimeMergedApply({
    result: insertResult({ mutation: "connect", source }),
    elements: [character],
    groups: [],
    shared3dStage: undefined,
    targetElementId: undefined,
    canvasWidth: 720, canvasHeight: 1080,
    newElementId: "background-1",
    allocatedBundleId: "bundle-1",
    allocatedGroupId: "group-1",
    dccSource: null,
  });
  expect(plan.ok).toBe(true);
  if (!plan.ok) throw new Error("code" in plan ? plan.code : plan.message);
  return { source, plan };
}

/**
 * `/studio` opens an instant realtime room even before a work is saved. The raster remains a
 * single self-contained image there, but its background anchor and Shared Stage relationship must
 * survive apply/reopen just like the separated-LT path.
 */
describe("Studio BG3D realtime-room insert materialization", () => {
  it("같은 모델의 원고 인물 두 명을 컷마다 다른 자리에 다시 열고 마지막 연결을 풀 때만 둘 다 표시한다", async () => {
    const left = characterElement();
    const right = { ...characterElement(), id: "character-2", name: "친구", x: 360 };
    const actors = [left, right];
    const ids = actors.map(actor => actor.id);
    const pose = (x: number, rotationY: number) => ({ position: [x, 0, 0.4] as const, rotationY });
    const originalPositions = new Map([[left.id, pose(-0.6, 0.3)], [right.id, pose(0.8, -0.4)]]);
    const nextPositions = new Map([[right.id, pose(-1, 0.5)], [left.id, pose(0.45, -0.9)]]);
    const capture = (placements: typeof originalPositions) => {
      const cast = createStudioShared3dSceneSessionFromElements(actors, { placements });
      const receipt = createStudioBg3dLinkedCharacterCapture([...placements.keys()], cast.characters);
      if (receipt?.stagePlacements.length !== 2) throw new Error("두 인물의 배치가 필요합니다.");
      return receipt;
    };
    const first = planStudioBg3dRealtimeMergedApply({
      result: { ...insertResult({ mutation: "connect" }), linkedCharacterCapture: capture(originalPositions) },
      elements: actors, groups: [], shared3dStage: undefined, targetElementId: undefined,
      canvasWidth: 720, canvasHeight: 1080, dccSource: null,
      newElementId: "first", allocatedBundleId: "first-scene", allocatedGroupId: "first-group",
    });
    if (!first.ok || !first.nextShared3dStage) throw new Error("첫 컷의 연결이 없습니다.");
    expect(first.hiddenElementIds).toEqual(ids);
    const page: PageState = {
      id: "two-actors", bg: "#fff", bgGrad: null, canvasW: 720, canvasH: 1080,
      elements: [...first.nextElements], groups: [...first.nextGroups], shared3dStage: first.nextShared3dStage,
    };
    const before = structuredClone(page);
    const scene = normalizeStudioBg3dSceneDocument({
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
      camera: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, fovDegrees: 67 },
    });
    const receipt = capture(nextPositions);
    const request = {
      ...insertResult({ mutation: "refresh", png: VALID_UPDATED_PNG }),
      bg3dScene: scene, linkedCharacterCapture: receipt,
      cutCopy: { source: { page, bundleId: first.bundleId }, frameId: null },
    };
    for (const elementIds of [[left.id], [left.id, left.id], [left.id, "stranger"]]) {
      expect(await planStudioBg3dCutCopy(page, first.anchorElementId, {
        ...request, linkedCharacterCapture: { ...receipt, elementIds },
      })).toBeNull();
    }
    const copy = await planStudioBg3dCutCopy(page, first.anchorElementId, request);
    if (!copy) throw new Error("두 배우를 다음 컷에 배치할 수 없습니다.");
    const apply = (result: StudioBackground3DInsertResult) => planStudioBg3dRealtimeMergedApply({
      result, elements: copy.elements, groups: copy.groups, shared3dStage: page.shared3dStage,
      canvasWidth: 720, canvasHeight: copy.canvasH, insertion: copy.insertion, targetElementId: undefined,
      newElementId: "second", allocatedBundleId: "second-scene", allocatedGroupId: "second-group", dccSource: null,
    });
    const [a, b] = receipt.stagePlacements;
    if (!a || !b) throw new Error("두 배우의 촬영 원본이 없습니다.");
    expect(apply({ ...copy.render, linkedCharacterCapture: {
      ...receipt, stagePlacements: [{ ...a, expectedRuntimeKey: b.expectedRuntimeKey }, b],
    } }).ok).toBe(false);
    expect(page).toEqual(before);

    const second = apply(copy.render);
    if (!second.ok) throw new Error("두 번째 컷을 저장하지 못했습니다.");
    expect(second.hiddenElementIds).toEqual([]);
    expect(second.restoredElementIds).toEqual([]);
    expect(second.nextElements.slice(0, page.elements.length)).toEqual(before.elements);
    const serialized = serializeStudioShared3dStageCollectionDocument(second.nextShared3dStage);
    const restored = serialized && parseStudioShared3dStageCollectionDocument(JSON.parse(serialized));
    if (!restored) throw new Error("두 컷의 연결을 다시 읽을 수 없습니다.");
    expect(restored.visibilityReceipts).toEqual(first.nextShared3dStage.visibilityReceipts);
    expect(restored.visibilityReceipts).toHaveLength(2);
    const reopened: PageState = {
      ...page, canvasH: copy.canvasH, elements: structuredClone([...second.nextElements]),
      groups: [...second.nextGroups], shared3dStage: restored,
    };
    expect(scene.output.exportAspectRatio).toBeUndefined();
    const expectedCopy = { ...scene, output: { ...scene.output, exportAspectRatio: 16 / 9 } };
    expect(copy.render.bg3dScene).toEqual(expectedCopy);
    for (const [plan, positions, expectedScene] of [
      [first, originalPositions, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT], [second, nextPositions, expectedCopy],
    ] as const) {
      const target = { pageId: page.id, scope: "원고", layerId: plan.anchorElementId };
      expect(resolveStudioBg3dHistoryTarget(target, target.scope, [reopened], false, true)?.source.scene).toEqual(expectedScene);
      const cast = createStudioShared3dSceneSessionForStage(restored, reopened.elements, plan.bundleId);
      expect(cast.characters).toHaveLength(2);
      for (const id of ids) {
        expect(cast.characters.find(character => character.elementId === id)).toMatchObject({
          runtimeKey: receipt.stagePlacements.find(actor => actor.elementId === id)?.expectedRuntimeKey,
          stageTransform: positions.get(id), placementAuthority: "stage-override",
        });
      }
    }

    const unlink = (current: PageState, targetElementId: string) => planStudioBg3dRealtimeMergedApply({
      result: insertResult({ mutation: "unlink" }), elements: current.elements, groups: current.groups ?? [],
      shared3dStage: current.shared3dStage, targetElementId, canvasWidth: 720, canvasHeight: current.canvasH,
      newElementId: "unused", allocatedBundleId: "unused-scene", allocatedGroupId: "unused-group", dccSource: null,
    });
    const one = unlink(reopened, first.anchorElementId);
    if (!one.ok || !one.nextShared3dStage) throw new Error("두 번째 연결이 남아 있어야 합니다.");
    expect(one.restoredElementIds).toEqual([]);
    expect(one.nextShared3dStage.visibilityReceipts).toEqual(restored.visibilityReceipts);
    expect(one.nextElements.filter(el => ids.includes(el.id))).toEqual(actors.map(actor => ({ ...actor, hidden: true })));
    const last = unlink({
      ...reopened, elements: [...one.nextElements], groups: [...one.nextGroups], shared3dStage: one.nextShared3dStage,
    }, second.anchorElementId);
    if (!last.ok) throw new Error("마지막 연결을 해제하지 못했습니다.");
    expect(last.nextShared3dStage).toBeUndefined();
    expect(last.restoredElementIds).toEqual(ids);
    expect(last.nextElements.filter(el => ids.includes(el.id))).toEqual(actors.map(actor => ({ ...actor, hidden: false })));
  });

  it("다음 컷을 통해 같은 인물을 공유해도 각 장면 배치와 단 한 번의 숨김 기록을 지킨다", async () => {
    const { source, plan } = planConnectedInsert();
    const page: PageState = {
      id: "webtoon", bg: "#fff", bgGrad: null, canvasW: 720, canvasH: 1080, elements: [...plan.nextElements],
      groups: [...plan.nextGroups], shared3dStage: plan.nextShared3dStage,
    };
    const connected = insertResult({ mutation: "refresh", source });
    const cutCopy = { source: { page, bundleId: plan.bundleId }, frameId: null };
    const transform = { position: [0.9, 0, 0.45] as const, rotationY: 0.7 };
    const capture = {
      ...connected, cutCopy,
      linkedCharacterCapture: {
        kind: "full-fidelity-linked-vrm-capture" as const, elementIds: [source.elementId],
        stagePlacements: [{ elementId: source.elementId, expectedRuntimeKey: source.runtimeKey, transform }],
      },
    };
    const copy = await planStudioBg3dCutCopy(page, plan.anchorElementId, capture);
    if (!copy) throw new Error("원본 연결을 유지할 수 없습니다.");
    expect(copy.render.sharedStageMutation?.kind).toBe("connect");
    const next = planStudioBg3dRealtimeMergedApply({
      result: copy.render, elements: copy.elements, groups: copy.groups,
      shared3dStage: page.shared3dStage, targetElementId: undefined,
      canvasWidth: 720, canvasHeight: copy.canvasH, insertion: copy.insertion,
      newElementId: "background-2", allocatedBundleId: "bundle-2", allocatedGroupId: "group-2", dccSource: null,
    });
    if (!next.ok) throw new Error("code" in next ? next.code : next.message);
    expect(next.hiddenElementIds).toEqual([]);
    expect(next.restoredElementIds).toEqual([]);
    expect(next.nextElements.slice(0, page.elements.length)).toEqual(page.elements);
    const previous = migrateStudioShared3dStageCollectionDocument(page.shared3dStage);
    const collection = migrateStudioShared3dStageCollectionDocument(next.nextShared3dStage);
    expect(collection?.visibilityReceipts).toEqual(previous?.visibilityReceipts);
    expect(collection?.visibilityReceipts).toHaveLength(1);
    expect(collection?.stages).toHaveLength(2);
    expect(collection?.stages[0]).toEqual(previous?.stages[0]);
    expect(collection?.stages[1]?.characters[0]?.placement).toEqual(transform);
    for (const bundleId of [plan.bundleId, next.bundleId]) {
      expect(resolveStudioShared3dStageCollectionForBundle(collection, next.nextElements, bundleId)).toMatchObject({
        phase: "ready", linkedCharacterElementIds: [source.elementId],
      });
    }
    expect(await planStudioBg3dCutCopy(page, plan.anchorElementId, { ...insertResult({ mutation: "background-only" }), cutCopy })).toBeNull();
    page.elements = page.elements.filter(el => el.id !== source.elementId);
    expect(await planStudioBg3dCutCopy(page, plan.anchorElementId, capture)).toBeNull();
    page.elements = plan.nextElements.map(el => el.id === source.elementId ? { ...el, hidden: false } : el);
    expect(await planStudioBg3dCutCopy(page, plan.anchorElementId, capture)).toBeNull();
  });

  it("atomically inserts a merged background and a resolvable persisted character connection", () => {
    const { plan } = planConnectedInsert();
    const background = plan.nextElements.find(({ id }) => id === plan.anchorElementId);
    const character = plan.nextElements.find(({ id }) => id === "character-1");

    expect(background).toMatchObject({
      id: "background-1",
      type: "image",
      src: VALID_COMPOSITE_PNG,
      bg3dLtBundleId: "bundle-1",
      bg3dLtRole: "main-line",
      bg3dLtRenderMode: "combined",
      groupId: "group-1",
      bg3dScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    });
    expect(plan.nextGroups).toEqual([
      expect.objectContaining({ id: "group-1", name: "3D LT 배경" }),
    ]);
    expect(character).toMatchObject({ id: "character-1", hidden: true });
    expect(plan.hiddenElementIds).toEqual(["character-1"]);
    expect(resolveStudioShared3dStageCollectionForBundle(
      plan.nextShared3dStage,
      plan.nextElements,
      plan.bundleId,
    )).toMatchObject({
      phase: "ready",
      backgroundElementId: "background-1",
      linkedCharacterElementIds: ["character-1"],
    });
  });

  it("keeps the same bundle identity while updating the selected merged background", () => {
    const first = planConnectedInsert();
    const updated = planStudioBg3dRealtimeMergedApply({
      result: insertResult({
        mutation: "refresh",
        source: first.source,
        png: VALID_UPDATED_PNG,
      }),
      elements: first.plan.nextElements.map((el) => el.id === first.plan.anchorElementId ? { ...el, name: "1컷 · 복도" } : el),
      groups: first.plan.nextGroups.map((group) => ({ ...group, name: "1컷 카메라" })),
      shared3dStage: first.plan.nextShared3dStage,
      targetElementId: first.plan.anchorElementId,
      canvasWidth: 720, canvasHeight: 1080,
      newElementId: "must-not-be-used",
      allocatedBundleId: "must-not-replace-bundle",
      allocatedGroupId: "must-not-replace-group",
      dccSource: null,
    });

    expect(updated.ok).toBe(true);
    if (!updated.ok) throw new Error("code" in updated ? updated.code : updated.message);
    expect(updated.anchorElementId).toBe("background-1");
    expect(updated.bundleId).toBe("bundle-1");
    expect(updated.nextElements.filter(({ id }) => id === "background-1")).toHaveLength(1);
    expect(updated.nextElements.find(({ id }) => id === "background-1")).toMatchObject({
      name: "1컷 · 복도", src: VALID_UPDATED_PNG,
      bg3dLtBundleId: "bundle-1",
      bg3dLtRole: "main-line",
      bg3dLtRenderMode: "combined",
      groupId: "group-1",
    });
    expect(updated.nextGroups[0]?.name).toBe("1컷 카메라");
    expect(resolveStudioShared3dStageCollectionForBundle(
      updated.nextShared3dStage,
      updated.nextElements,
      updated.bundleId,
    ).phase).toBe("ready");
  });

  it("persists an explicit background-only Stage without hiding character sources", () => {
    const character = characterElement();
    const plan = planStudioBg3dRealtimeMergedApply({
      result: insertResult({ mutation: "background-only" }),
      elements: [character],
      groups: [],
      shared3dStage: undefined,
      targetElementId: undefined,
      canvasWidth: 720, canvasHeight: 1080,
      newElementId: "background-only",
      allocatedBundleId: "bundle-background-only",
      allocatedGroupId: "group-background-only",
      dccSource: null,
    });

    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error("code" in plan ? plan.code : plan.message);
    expect(plan.hiddenElementIds).toEqual([]);
    expect(plan.nextElements.find(({ id }) => id === character.id)?.hidden).not.toBe(true);
    expect(studioShared3dStageEntryAsDocument(
      plan.nextShared3dStage,
      plan.bundleId,
    )).toMatchObject({ capturePolicy: "background-only", characters: [] });
  });

  it("unlink restores the Stage-owned hidden character and removes the last sidecar", () => {
    const first = planConnectedInsert();
    const unlinked = planStudioBg3dRealtimeMergedApply({
      result: insertResult({ mutation: "unlink" }),
      elements: first.plan.nextElements,
      groups: first.plan.nextGroups,
      shared3dStage: first.plan.nextShared3dStage,
      targetElementId: first.plan.anchorElementId,
      canvasWidth: 720, canvasHeight: 1080,
      newElementId: "must-not-be-used",
      allocatedBundleId: "must-not-replace-bundle",
      allocatedGroupId: "must-not-replace-group",
      dccSource: null,
    });

    expect(unlinked.ok).toBe(true);
    if (!unlinked.ok) throw new Error("code" in unlinked ? unlinked.code : unlinked.message);
    expect(unlinked.nextShared3dStage).toBeUndefined();
    expect(unlinked.restoredElementIds).toEqual(["character-1"]);
    expect(unlinked.nextElements.find(({ id }) => id === "character-1")?.hidden).not.toBe(true);
    expect(unlinked.nextElements.find(({ id }) => id === "background-1")).toMatchObject({
      bg3dLtBundleId: "bundle-1",
    });
  });

  it("keeps a realtime merged insert valid for an ordinary separated-LT edit", () => {
    const first = planConnectedInsert();
    const ordinary = planStudioBg3dLtLayers<El, typeof DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT>({
      elements: first.plan.nextElements,
      groups: first.plan.nextGroups,
      render: {
        kind: "separated",
        width: 960,
        height: 540,
        layers: [{ role: "color", pngDataUrl: VALID_COLOR_PNG, width: 960, height: 540 }],
        bg3dScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
      },
      targetElementId: first.plan.anchorElementId,
      allocations: { elementIds: { color: "ordinary-color" } },
      newElementTemplate: rasterImage("ordinary-template", VALID_COLOR_PNG),
    });

    expect(ordinary.ok).toBe(true);
    if (!ordinary.ok) throw new Error(ordinary.code);
    expect(ordinary.operation).toBe("update");
    expect(ordinary.bundleId).toBe("bundle-1");
    expect(ordinary.groupId).toBe("group-1");
    expect(ordinary.nextElements.find(({ id }) => id === ordinary.anchorElementId)).toMatchObject({
      id: "ordinary-color",
      bg3dLtBundleId: "bundle-1",
      bg3dLtRole: "color",
      bg3dLtRenderMode: "separated",
      groupId: "group-1",
      bg3dScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    });
  });

  it.each(["existing-color", "existing-main-line"])(
    "collapses the whole separated bundle when realtime refresh targets %s",
    (targetElementId) => {
      const character = characterElement();
      const source = createStudioShared3dSceneSessionFromElements([character]).characters[0]!;
      const separated = planStudioBg3dLtLayers<El, typeof DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT>({
        elements: [character],
        groups: [],
        render: {
          kind: "separated",
          width: 960,
          height: 540,
          layers: [
            { role: "color", pngDataUrl: VALID_COLOR_PNG, width: 960, height: 540 },
            { role: "main-line", pngDataUrl: VALID_LINE_PNG, width: 960, height: 540 },
          ],
          bg3dScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
        },
        allocations: {
          bundleId: "existing-bundle",
          groupId: "existing-group",
          elementIds: {
            color: "existing-color",
            "main-line": "existing-main-line",
          },
        },
        newElementTemplate: rasterImage("separated-template", VALID_LINE_PNG),
      });
      expect(separated.ok).toBe(true);
      if (!separated.ok) throw new Error(separated.code);

      const collapsed = planStudioBg3dRealtimeMergedApply({
        result: insertResult({ mutation: "connect", source, png: VALID_UPDATED_PNG }),
        elements: separated.nextElements,
        groups: separated.nextGroups,
        shared3dStage: undefined,
        targetElementId,
        canvasWidth: 720, canvasHeight: 1080,
        newElementId: "unused-collapsed-element",
        allocatedBundleId: "unused-collapsed-bundle",
        allocatedGroupId: "unused-collapsed-group",
        dccSource: null,
      });

      expect(collapsed.ok).toBe(true);
      if (!collapsed.ok) throw new Error("code" in collapsed ? collapsed.code : collapsed.message);
      expect(collapsed.anchorElementId).toBe("existing-main-line");
      expect(collapsed.bundleId).toBe("existing-bundle");
      expect(collapsed.nextElements.filter(
        (element) => element.type === "image" && element.bg3dLtBundleId === "existing-bundle",
      )).toHaveLength(1);
      expect(collapsed.nextElements.find(({ id }) => id === "existing-color")).toBeUndefined();
      expect(collapsed.nextElements.find(({ id }) => id === "existing-main-line")).toMatchObject({
        src: VALID_UPDATED_PNG,
        bg3dLtBundleId: "existing-bundle",
        bg3dLtRole: "main-line",
        bg3dLtRenderMode: "combined",
        groupId: "existing-group",
        bg3dScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
      });
      expect(collapsed.nextElements.filter(
        (element) => element.type === "image" && element.bg3dScene !== undefined,
      ).map(({ id }) => id)).toEqual(["existing-main-line"]);
      expect(collapsed.nextGroups).toEqual([
        expect.objectContaining({ id: "existing-group", name: "3D LT 배경" }),
      ]);
      expect(resolveStudioShared3dStageCollectionForBundle(
        collapsed.nextShared3dStage,
        collapsed.nextElements,
        collapsed.bundleId,
      )).toMatchObject({
        phase: "ready",
        backgroundElementId: "existing-main-line",
        linkedCharacterElementIds: ["character-1"],
      });
    },
  );

  it("wires the realtime branch through one element+group+Shared Stage commit before separated LT", () => {
    const body = applyBg3dRenderedImageBody();
    const realtimeBranch = body.indexOf("if (isRealtimeTeamSession && !sixPass && !keepLocalPasses && !detachComposite) {");
    const masterBranch = body.indexOf("if (masterEditMode) {");
    const realtime = body.slice(realtimeBranch, masterBranch);

    expect(realtimeBranch).toBeGreaterThanOrEqual(0);
    expect(masterBranch).toBeGreaterThan(realtimeBranch);
    expect(realtime).toContain("planStudioBg3dRealtimeMergedApply({");
    expect(realtime).toContain("commit([...realtimePlan.nextElements], {");
    expect(realtime).toContain("groups: [...realtimePlan.nextGroups],");
    expect(realtime).toContain("shared3dStage: realtimePlan.nextShared3dStage,");
    expect(realtime).toContain("expectStudioRasterImagePresentation({");
    expect(body.indexOf("if (isRealtimeTeamSession && !sixPass && !keepLocalPasses && !detachComposite) {")).toBeLessThan(
      body.indexOf("const plan = planStudioBg3dLtLayers"),
    );
  });

  it("reports the merged insert and saved Stage as a neutral notice, not an error", () => {
    const body = applyBg3dRenderedImageBody();
    const realtime = body.slice(
      body.indexOf("if (isRealtimeTeamSession && !sixPass && !keepLocalPasses && !detachComposite) {"),
      body.indexOf("if (masterEditMode) {"),
    );

    expect(realtime).toContain("setStatusNotice(");
    expect(realtime).toContain("한 레이어로 합쳐 추가했어요");
    expect(realtime).toContain("공유 연결도 함께 저장했어요");
    expect(realtime).not.toContain("setError(\n        `실시간 공동 편집이라");
  });

  it("clears a stale notice when a new 3D background insert starts", () => {
    const body = applyBg3dRenderedImageBody();
    const head = body.slice(0, body.indexOf("const anchorLayer"));

    expect(head).toContain("setError(null);");
    expect(head).toContain("setStatusNotice(null);");
  });
});
