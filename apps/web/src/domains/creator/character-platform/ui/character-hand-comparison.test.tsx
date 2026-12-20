// @vitest-environment jsdom
import { createRoot } from "@react-three/fiber";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { Euler, Quaternion, Vector2 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { VrmActor } from "../../vrm/StudioVrmActor";
import { DEFAULT_STUDIO_VRM_TEXTURE_PAINT_SETTINGS } from "../../vrm/StudioVrmPoserTypes";
import { DEFAULT_VRM_MATERIAL_FX } from "../../vrm/studio-vrm-poser-utils";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "../../vrm/studio-vrm-pose-translations";
import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../document/character-document";
import { migrateCharacterDocumentV2ToV3 } from "../document/character-document-document";
import { CharacterDocumentV3Repository } from "../document/character-document-repository";
import { handComparisonPose } from "../pose-document/character-hand-comparison";
import { captureCharacterPoseRuntimeV3 } from "../pose-document/character-pose-runtime-adapter";
import { useCharacterPoseRuntime } from "../pose-document/use-character-pose-runtime";
import { createAuthoringPoseVrm } from "../runtime/__fixtures__/character-authoring-vrm";
import { createEmptyCharacterRecipe } from "../sculpt-workspace/character-sculpt-recipe";
import { CharacterShaperSummaryBar } from "../sculpt-workspace/CharacterSculptSummaryBar";
import { CharacterShaperOutputDock } from "../sculpt-workspace/CharacterSculptOutputDock";
import { CharacterShaperViewportHud } from "../sculpt-workspace/CharacterSculptViewportHud";
import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { useCharacterAuthoringAuthority } from "./use-character-authoring-authority";
import { useCharacterAuthoringInputs } from "./use-character-authoring-inputs";
import { useCharacterDocumentBinding } from "./use-character-document-binding";

import type { FingerRotationMap } from "../../vrm/studio-vrm-poser-utils";
import type { CharacterPoseDocumentV3 } from "../pose-document/character-pose";

afterEach(cleanup);

function rotation(x: number, y: number, z: number): [number, number, number, number] {
  const q = new Quaternion().setFromEuler(new Euler(x, y, z));
  return [q.x, q.y, q.z, q.w];
}

async function setup(cut?: FingerRotationMap) {
  const vrm = createAuthoringPoseVrm();
  const recipe = createEmptyCharacterRecipe();
  const initial = {
    ...migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
      documentId: "character:hand", model: { assetId: "hero", assetVersion: "1", contentSha256: null, mode: "canonical" },
      compatibility: { grade: "canonical", supported: [], partial: [], unsupported: [], sourceRevision: "test" },
      recipe: projectCharacterRecipeV1(recipe), colors: recipe.colors,
    })),
    pose: captureCharacterPoseRuntimeV3({ source: vrm, poseId: "opening", generationId: 0, includeFingers: !cut }),
  };
  const repository = new CharacterDocumentV3Repository({ storeFactory: async () => ({
    get: async () => null, set: async () => undefined, delete: async () => undefined,
  }) });
  const h = poserTestHost({
    vrm, status: "ready", activeModelId: "hero", activeCameraId: "custom", setActiveCameraId: vi.fn(),
    fingerEdits: {}, effectiveFingerEdits: {}, setFingerEdits: vi.fn(), setCustomBones: vi.fn(),
    setCustomYOffset: vi.fn(), setPoseTranslations: vi.fn(), setBodyRotation: vi.fn(), resettlePhysics: vi.fn(),
    customBones: {}, customYOffset: 0, bodyRotation: 0, poseTranslations: { root: [0, 0, 0], bones: {} },
  });
  const hook = renderHook(() => {
    const authoring = useCharacterAuthoringAuthority(initial, "hand", { repository, autosave: false, synchronizeProjection: false });
    const runtime = useCharacterShaperBinding(h, { runtimeOnly: true });
    const binding = useCharacterDocumentBinding(runtime, authoring, h);
    useCharacterPoseRuntime({ h, authoring, selectedRegions: ["left-arm"] });
    const input = useCharacterAuthoringInputs(h, authoring, true, cut);
    return { authoring, binding, input };
  });
  const current = () => hook.result.current;
  await waitFor(() => expect(current().authoring.hydrated).toBe(true));
  const opening = current().authoring.snapshot.document;
  const edited: CharacterPoseDocumentV3 = {
    ...opening.pose, poseId: "dialogue", generationId: 1,
    bones: { ...opening.pose.bones, leftUpperArm: rotation(0.2, 0.4, 0.6), leftHand: rotation(0.05, 0.3, -0.2),
      leftIndexProximal: rotation(0, 0.15, 0.9), rightIndexProximal: rotation(0, -0.1, -0.7) },
  };
  act(() => {
    const result = current().authoring.dispatch({ commandId: "pose/dialogue", source: "user", label: "대화",
      expectedDocumentId: opening.documentId, expectedRevision: opening.revision, operations: [{ kind: "set-pose", pose: edited }] });
    expect(result.status).toBe("applied");
  });
  h.fingerEdits = current().input.fingerEdits;
  h.effectiveFingerEdits = h.fingerEdits;
  hook.rerender();
  vi.clearAllMocks();
  return { current, opening, vrm, h };
}

describe("상세 손 비교", () => {
  it("카메라가 멈춘 정지 화면에서도 비교하고 놓는 두 순간에 실제 손가락을 다시 그린다", async () => {
    const { current, vrm } = await setup({});
    act(() => current().binding.setHandSide("left"));
    const canvas = document.createElement("canvas");
    const root = createRoot(canvas);
    const noop = () => undefined;
    const frames: Quaternion[] = [];
    const index = vrm.humanoid.getRawBoneNode("leftIndexProximal");
    if (!index) throw new Error("검지 뼈대가 필요합니다.");
    const gl = {
      domElement: canvas, render: () => frames.push(index.quaternion.clone()), setSize: noop, setPixelRatio: noop,
      getPixelRatio: () => 1, getSize: (size: Vector2) => size.set(10, 10),
      xr: { enabled: false, isPresenting: false, addEventListener: noop, removeEventListener: noop, setAnimationLoop: noop },
    };
    await root.configure({ gl, frameloop: "demand", dpr: 1, size: { width: 10, height: 10, top: 0, left: 0 } });
    const props = {
      vrm, bodyRotation: 0, customBones: {}, customYOffset: 0, poseTranslations: EMPTY_STUDIO_VRM_POSE_TRANSLATIONS,
      expressionWeights: {}, customColors: {}, materialFx: DEFAULT_VRM_MATERIAL_FX, webcamActive: false,
      trackingDataRef: { current: null }, idleAnimation: false, bodyScale: { height: 1, width: 1 }, rigRevision: 0,
      texturePaintEnabled: false, texturePaintMutationBlockedRef: { current: false }, texturePaintRuntime: null,
      texturePaintSettings: DEFAULT_STUDIO_VRM_TEXTURE_PAINT_SETTINGS, texturePaintEyedropperActive: false,
      onTexturePaintColorSampled: noop, onTexturePaintEyedropperComplete: noop, onTexturePaintSurfaceStateChange: noop,
    };
    const draw = async () => {
      frames.length = 0;
      await act(async () => { root.render(<VrmActor {...props} fingerEdits={current().input.effectiveFingerEdits} />); });
      await waitFor(() => expect(frames.length).toBeGreaterThan(0));
      return frames[frames.length - 1];
    };
    try {
      const edited = await draw();
      const wrist = vrm.humanoid.getRawBoneNode("leftHand")?.quaternion.toArray();
      act(() => current().binding.setCompareActive(true, "hand"));
      const original = await draw();
      expect(original.angleTo(edited)).toBeGreaterThan(0.4);
      expect(vrm.humanoid.getRawBoneNode("leftHand")?.quaternion.toArray()).toEqual(wrist);
      act(() => current().binding.setCompareActive(false));
      const restored = await draw();
      expect(restored.angleTo(edited)).toBeLessThan(1e-6);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("양손을 적용할 때 보는 손을 따로 알리고 포커스를 잃으면 편집하던 원고로 복귀한다", async () => {
    const { current, h } = await setup();
    const before = current().authoring.snapshot;
    const view = (id: string) => <>
      <CharacterShaperSummaryBar h={h} binding={current().binding} handDetail advanced={false}
        onToggleAdvanced={vi.fn()} onClose={vi.fn()} titleId="title" descriptionId="desc" />
      <CharacterShaperViewportHud h={h} binding={current().binding} compact detailId={id} />
      <CharacterShaperOutputDock h={h} binding={{ ...current().binding, previewEntryId: current().authoring.snapshot.previewCommandId }}
        drawer={null} onOpenDrawer={vi.fn()} paintActive={false} onTogglePaint={vi.fn()} compact />
    </>;
    const panel = render(view("inspectLeftHand"));
    expect(screen.getByText("양손 적용 · 왼손 보기")).toBeTruthy();
    panel.rerender(view("inspectRightHand"));
    expect(screen.getByText("양손 적용 · 오른손 보기")).toBeTruthy();
    const compare = screen.getByRole("button", { name: "손가락만 비교 (누르고 있기)" });
    fireEvent.pointerDown(compare, { button: 0, pointerId: 12 });
    panel.rerender(view("inspectRightHand"));
    expect(screen.getByText("처음 양손 모양")).toBeTruthy();
    expect(screen.queryByText(/후보 미리보기 중/u)).toBeNull();
    expect(screen.getByRole("button", { name: "캔버스에 추가" })).toHaveProperty("disabled", true);
    expect(current().authoring.snapshot.previewDocument).not.toBeNull();
    fireEvent.blur(window);
    panel.rerender(view("inspectRightHand"));
    expect(current().authoring.snapshot.previewDocument).toBeNull();
    expect(current().authoring.snapshot.document).toBe(before.document);
    expect(current().authoring.snapshot.historyLength).toBe(before.historyLength);
    expect(current().binding.handSide).toBe("both");
    expect(screen.getByRole("button", { name: "캔버스에 추가" })).toHaveProperty("disabled", false);
    expect(screen.getByText("양손 적용 · 오른손 보기")).toBeTruthy();
  });

  it.each(["left", "right", "both"] as const)("%s 손가락만 원래 굽힘·벌림으로 보고 전신, 손목, 카메라와 원고 이력을 보존한다", async side => {
    const { current, opening, vrm, h } = await setup();
    act(() => current().binding.setHandSide(side));
    const before = current().authoring.snapshot;
    const saved = current().authoring.exportJson();
    const actual = current().input.effectiveFingerEdits;
    const wrist = vrm.humanoid.getNormalizedBoneNode("leftHand")?.quaternion.toArray();
    expect(current().binding.canCompareFingers).toBe(true);
    act(() => current().binding.setCompareActive(true, "hand"));
    expect(current().binding.compareActive).toBe(true);
    const during = current().authoring.snapshot;
    expect(during.document).toBe(before.document);
    expect(during.historyLength).toBe(before.historyLength);
    expect(current().authoring.exportJson()).toBe(saved);
    const posed = before.document.pose.bones;
    const targets: CharacterPoseDocumentV3["bones"] = {
      ...posed,
      leftIndexProximal: (side === "right" ? posed : opening.pose.bones).leftIndexProximal,
      rightIndexProximal: (side === "left" ? posed : opening.pose.bones).rightIndexProximal,
    };
    expect(during.previewDocument?.pose.bones).toEqual(targets);
    for (const name of ["leftHand", "leftUpperArm", "leftIndexProximal", "rightIndexProximal"] as const) {
      const q = vrm.humanoid.getNormalizedBoneNode(name)?.quaternion;
      expect(q?.angleTo(new Quaternion(...targets[name]))).toBeLessThan(1e-6);
    }
    expect(vrm.humanoid.getNormalizedBoneNode("leftHand")?.quaternion.toArray()).toEqual(wrist);
    expect(current().input.effectiveFingerEdits).not.toEqual(actual);
    act(() => current().binding.setCompareActive(false));
    expect(current().authoring.snapshot.previewDocument).toBeNull();
    expect(current().authoring.snapshot.document).toBe(before.document);
    expect(current().authoring.snapshot.historyLength).toBe(before.historyLength);
    expect(current().input.effectiveFingerEdits).toBe(actual);
    for (const name of ["leftIndexProximal", "rightIndexProximal"] as const) {
      const q = vrm.humanoid.getNormalizedBoneNode(name)?.quaternion;
      expect(q?.angleTo(new Quaternion(...posed[name]))).toBeLessThan(1e-6);
    }
    for (const setter of [h.setCustomBones, h.setCustomYOffset, h.setBodyRotation, h.setPoseTranslations,
      h.setActiveCameraId, h.setFingerEdits, h.resettlePhysics]) expect(setter).not.toHaveBeenCalled();
  });

  it("생략된 원본 관절은 연결 컷의 벌림·굽힘을 쓰고 외부 비교는 그대로 전체 원고를 보여 준다", async () => {
    const cut: FingerRotationMap = { leftIndexProximal: [0, 0.08, 0.32] };
    const { current, opening } = await setup(cut);
    act(() => current().binding.setHandSide("left"));
    act(() => current().binding.setCompareActive(true, "hand"));
    expect(current().input.fingerEdits.leftIndexProximal).toEqual(cut.leftIndexProximal);
    expect(current().authoring.snapshot.previewDocument?.pose.poseId).toBe("dialogue");
    act(() => current().binding.setCompareActive(false));
    act(() => current().binding.setCompareActive(true));
    expect(current().authoring.snapshot.previewDocument?.pose).toEqual(opening.pose);
    act(() => current().binding.setCompareActive(false));
    expect(current().authoring.snapshot.historyLength).toBe(1);
    act(() => current().binding.undo());
    expect(current().binding.canCompareFingers).toBe(false);
  });

  it("잠긴 관절, 자동 그립과 같은 고정 대상 및 같은 회전의 부호 차이는 제외한다", async () => {
    const { current, opening } = await setup();
    const pose = current().authoring.snapshot.document.pose;
    const pinned = { ...pose, fixedControllers: [{ id: "pin", bone: "leftIndexProximal", lockPosition: false, lockRotation: true }] };
    expect(handComparisonPose(pinned, opening.pose, "both", ["rightIndexProximal"])).toBeNull();
    const same = { ...pose, bones: { ...pose.bones, leftIndexProximal: [0, 0, 0, -1] as const } };
    expect(handComparisonPose(same, opening.pose, "left", [])).toBeNull();
  });

  it("편집할 손이 바뀌면 임시 비교를 끝내고 늦게 도착한 놓기 동작은 다른 미리보기를 취소하지 않는다", async () => {
    const { current } = await setup();
    const binding = current().binding;
    const before = current().authoring.snapshot.document;
    act(() => binding.setCompareActive(true, "hand"));
    expect(current().binding.compareActive).toBe(true);
    act(() => current().binding.setHandSide("left"));
    expect(current().binding.handSide).toBe("left");
    expect(current().authoring.snapshot.previewDocument).toBeNull();
    act(() => {
      current().authoring.beginPreview({ commandId: "shaper.preview/pose", source: "user", label: "다른 포즈",
        expectedDocumentId: before.documentId, expectedRevision: before.revision,
        operations: [{ kind: "set-pose", pose: { ...before.pose, poseId: "sitting" } }] });
    });
    act(() => binding.setCompareActive(false));
    expect(current().authoring.snapshot.previewCommandId).toBe("shaper.preview/pose");
    expect(current().authoring.snapshot.document).toBe(before);
  });
});
