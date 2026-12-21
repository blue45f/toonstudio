// @vitest-environment jsdom
import { createRoot, extend } from "@react-three/fiber";
import { act } from "@testing-library/react";
import { Group, Mesh, Scene } from "three";
import { describe, expect, it, vi } from "vitest";

import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession, type StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import { StudioBg3dSharedCharacterSceneContent } from "./StudioBg3dSharedCharacterSceneContent";
import {
  hideStudioBg3dCaptureExcludedObjects, hideStudioBg3dDepthExcludedObjects, isStudioBg3dCaptureExcludedObject,
  registerStudioBg3dCaptureExcludedObject, registerStudioBg3dDepthExcludedObject, registerStudioBg3dPreviewCharacterGroup,
} from "./studio-bg3d-capture-exclusion";
import {
  resolveStudioBg3dSharedCharacterGrounding, type StudioBg3dSharedCharacterGroundingResult,
} from "./studio-bg3d-shared-character-grounding";

extend({ Group, Mesh });
const view = vi.hoisted(() => ({ waiting: null as Promise<void> | null, disconnected: vi.fn() }));
vi.mock("./StudioBg3dSharedVrmCharacter", async () => {
  const { useLayoutEffect } = await import("react");
  return { default: function Actor() {
    useLayoutEffect(() => () => { view.disconnected(); }, []);
    return <mesh name="character" />;
  } };
});
vi.mock("./StudioBg3dSharedCharacterContactShadow", () => ({ default: () => {
  if (view.waiting) throw view.waiting;
  return <group name="contact" />;
} }));

describe("원고 인물의 촬영 제외와 재연결", () => {
  it("동일한 R3F 모델과 표정을 유지하며 인물·접지 그림자를 함께 촬영에 다시 포함한다", async () => {
    const canvas = document.createElement("canvas"), scene = new Scene();
    const root = createRoot(canvas), noop = () => undefined;
    const gl = {
      domElement: canvas, render: noop, setSize: noop, setPixelRatio: noop, dispose: noop, forceContextLoss: noop,
      xr: { addEventListener: noop, removeEventListener: noop, isPresenting: false },
    };
    await root.configure({ gl, scene, size: { width: 320, height: 180, top: 0, left: 0 }, frameloop: "never", dpr: 1 });
    const [actor] = createStudioShared3dSceneSession([
      { elementId: "lead", label: "주연", scene: createStudioVrmSceneDocument() },
    ]).characters;
    const render = (
      include: boolean, source: StudioShared3dCharacterSource = actor,
      contactShadows: "all" | "background" | "off" = "all", grounding?: StudioBg3dSharedCharacterGroundingResult,
    ) => act(async () => {
      root.render(<StudioBg3dSharedCharacterSceneContent characters={[source]} includeInCapture={include}
        contactShadows={contactShadows} groundingResults={grounding ? { [source.runtimeKey]: grounding } : {}}
        onGrounding={noop} onSelect={noop} onStatus={noop} selectedElementId={null} surfaceRevision="floor" />);
    });
    try {
      await render(false, actor, "background");
      const original = scene.getObjectByName("character");
      expect(original).toBeInstanceOf(Mesh);
      let resume!: () => void;
      view.waiting = new Promise<void>(resolve => { resume = resolve; });
      await render(false, actor, "all");
      expect(scene.getObjectByName("contact")).toBeUndefined();
      expect(original?.parent?.visible).toBe(true);
      expect(view.disconnected).not.toHaveBeenCalled();
      await act(async () => { view.waiting = null; resume(); });
      expect(scene.getObjectByName("character")).toBe(original);
      expect(view.disconnected).not.toHaveBeenCalled();
      const model = scene.getObjectByName("character"), shadow = scene.getObjectByName("contact");
      if (!(model instanceof Mesh) || !model.parent || !shadow) throw new Error("주연 또는 그림자가 없어요.");
      const group = model.parent;
      expect(shadow.parent).toBe(group);
      model.morphTargetInfluences = [0.6];
      model.rotation.y = 0.3;
      registerStudioBg3dDepthExcludedObject(shadow);
      const check = (included: boolean) => {
        expect(scene.getObjectByName("character")).toBe(model);
        expect(scene.getObjectByName("contact")).toBe(shadow);
        expect(model.parent).toBe(group);
        expect(model.morphTargetInfluences).toEqual([0.6]);
        expect(model.rotation.y).toBe(0.3);
        expect(isStudioBg3dCaptureExcludedObject(group)).toBe(!included);
        const restore = hideStudioBg3dCaptureExcludedObjects(scene);
        try {
          expect(group.visible).toBe(included);
          expect(shadow.visible).toBe(true);
          const depth = hideStudioBg3dDepthExcludedObjects(scene);
          expect(shadow.visible).toBe(false);
          depth();
        } finally { restore(); }
        expect(group.visible).toBe(true);
        expect(shadow.visible).toBe(true);
      };
      check(false);
      await render(true);
      check(true);
      await render(false);
      check(false);
      await render(true, { ...actor, compatibility: { ...actor.compatibility,
        previewOmissions: [{ code: "costume", label: "미지원 의상" }] } });
      check(false);
      await render(true);
      check(true);
      await render(false);
      check(false);
      await render(false, actor, "off");
      expect(scene.getObjectByName("contact")).toBeUndefined();
      expect(scene.getObjectByName("character")).toBe(model);
      await render(false, actor, "background");
      expect(scene.getObjectByName("contact")).toBeUndefined();
      expect(scene.getObjectByName("character")).toBe(model);
      const grounding = (source: "stage-plane" | "background-surface") => {
        const y = source === "stage-plane" ? 0 : 0.28;
        return resolveStudioBg3dSharedCharacterGrounding({
          identity: { elementId: actor.elementId, modelRuntimeKey: actor.modelRuntimeKey, placementHash: actor.placementHash },
          placementY: y, anchors: [{ kind: "left-foot", point: [0, y, 0] }],
          surfaceHit: { source, point: [0, y, 0], normal: [0, 1, 0],
            ...(source === "background-surface" ? { targetEntityId: "platform" } : {}) },
        });
      };
      const platform = grounding("background-surface"), plane = grounding("stage-plane");
      expect(platform.ok && plane.ok).toBe(true);
      await render(true, actor, "background", platform);
      expect(scene.getObjectByName("contact")?.parent).toBe(group);
      await render(true, actor, "background", plane);
      expect(scene.getObjectByName("contact")).toBeUndefined();
      await render(true, actor, "off", platform);
      expect(scene.getObjectByName("contact")).toBeUndefined();
      expect(scene.getObjectByName("character")).toBe(model);
      expect(model.morphTargetInfluences).toEqual([0.6]);
      await act(async () => { root.render(null); });
      expect(isStudioBg3dCaptureExcludedObject(group)).toBe(false);
    } finally {
      view.waiting = null;
      await act(async () => { root.unmount(); });
    }
  });

  it("미리보기 제외 상태를 정리해도 영구 제외한 편집 표시에는 영향을 주지 않는다", () => {
    const helper = new Group();
    registerStudioBg3dCaptureExcludedObject(helper);
    const release = registerStudioBg3dPreviewCharacterGroup(helper);
    release?.();
    expect(isStudioBg3dCaptureExcludedObject(helper)).toBe(true);
  });
});
