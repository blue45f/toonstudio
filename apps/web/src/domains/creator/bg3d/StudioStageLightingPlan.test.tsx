// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Group } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dAssistantFrameStep } from "./StudioBg3dAssistantFrameStep";
import { StudioStageLightingPlan } from "./StudioStageLightingPlan";
import { studioBg3dLightAnglesToDirection } from "./studio-bg3d-light-direction";
import { applyStudioBg3dWebtoonAtmospherePresetToDocument } from "./studio-bg3d-lighting-studio";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as scene } from "./studio-bg3d-scene-document";
import { fitStudioBg3dDirectionalShadowFrustum } from "./studio-bg3d-shadow-frustum";
import { stageLightPlan, type StageLightHost } from "./studio-stage-light-plan";

const front = { ...scene.camera, position: [1, 1, 6], target: [1, 1, 1] } as const;
const reverse = { ...front, position: [1, 1, -4] } as const;
const right = studioBg3dLightAnglesToDirection({ azimuthDeg: 90, elevationDeg: 30 });
const lighting = { ...scene.lighting, key: { ...scene.lighting.key, direction: right, intensity: 1 } };
const host = { sceneBaseDocument: { ...scene, lighting, camera: front } };

beforeEach(() => { vi.stubGlobal("IntersectionObserver", undefined); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("장면 도우미의 조명 평면도", () => {
  it("실제 그림자 조명의 대상에서 광원으로 향하는 벡터를 읽고 역각에서만 좌우를 뒤집는다", () => {
    const keyShadowFit = fitStudioBg3dDirectionalShadowFrustum({
      direction: right, bounds: null, focus: [-70, 15, 88], mapSize: 1024,
    });
    const h = { ...host, keyShadowFit, cameraNavigation: { readLiveView: () => reverse } };
    const back = stageLightPlan(h);
    expect(back?.key).toMatchObject({ sector: 6, elevation: 30 });
    expect(back?.key?.azimuth).toBeCloseTo(90);
    expect(back?.camera.z).toBeLessThan(0);
    const { rerender } = render(<StudioStageLightingPlan h={host} />);
    expect(screen.getByText("오른쪽")).toBeDefined();
    rerender(<StudioStageLightingPlan h={h} />);
    expect(screen.getByText("왼쪽")).toBeDefined();
    expect(screen.getByText("고도 30°")).toBeDefined();
  });

  it("여러 인물과 카메라의 축척을 맞추며 부모 변환, 숨김, 소품, 준비 상태를 구분한다", () => {
    const child = new Group();
    child.matrixWorld.makeTranslation(2, 1, 1);
    const cast: StageLightHost = {
      ...host,
      sharedCharacters: [{ elementId: "lead", runtimeKey: "lead", label: "주연", placementHash: "sha256:lead",
        stageTransform: { position: [0, 0, 1], rotationY: 0 } }],
      customModels: [
        { id: "child", parentId: "parent", modelId: "actor", position: [200, 0, 0] },
        { id: "missing", parentId: "absent", modelId: "actor", position: [0, 0, 0] },
        { id: "seat", modelId: "bench", position: [1, 0, 1] },
        { id: "hidden", visible: false, modelId: "actor", position: [1, 0, 1] },
        { id: "failed", modelId: "actor", position: [2, 0, 2] },
      ],
      genericModelClassifications: new Map([["actor", "character"], ["bench", "prop"]]),
      primitiveObjectsRef: { current: new Map([["child", child]]) }, failedCloneIds: new Set(["failed"]),
    };
    const plan = stageLightPlan(cast);
    expect(plan?.actors).toHaveLength(2);
    expect(plan?.actors[0].x).toBeCloseTo(26 / 5);
    expect(plan?.actors[1].x).toBeCloseTo(-26 / 5);
    const { container } = render(<StudioStageLightingPlan h={cast} />);
    expect(screen.getByRole("img", { name: /인물 2명.*주연/u })).toBeDefined();
    expect(container.querySelectorAll("[data-stage-actor]")).toHaveLength(2);
    child.visible = false;
    expect(stageLightPlan(cast)?.actors).toHaveLength(1);
  });

  it("수직광과 꺼진 광원에 평면 화살표를 붙이지 않고 탑뷰에는 좌우를 단정하지 않는다", () => {
    const above = { ...front, position: [1, 5, 1] } as const;
    const h = { sceneBaseDocument: { ...host.sceneBaseDocument, camera: above } };
    expect(stageLightPlan(h)?.key?.sector).toBeNull();
    const lights = { ...lighting, key: { ...lighting.key, direction: [0, 1, 0] as const }, fill: { ...lighting.fill, intensity: 0 } };
    const { container } = render(<StudioStageLightingPlan h={{ sceneBaseDocument: { ...h.sceneBaseDocument, lighting: lights } }} />);
    expect(container.querySelector("[data-stage-camera]")).toBeNull();
    expect(container.querySelector("[data-light]")).toBeNull();
    expect(screen.getByText("바로 위")).toBeDefined();
    expect(screen.getByText("꺼짐")).toBeDefined();
    expect(screen.getByText("인물 없음")).toBeDefined();
    expect(stageLightPlan({})).toBeNull();
    expect(stageLightPlan({ ...host, viewportApiRef: { current: null } })).toBeNull();
  });

  it("간편 조명 버튼과 같은 문서를 사용하고 조절 버튼을 추가하지 않는다", () => {
    const apply = vi.fn();
    const step = (h: StageLightHost) => <StudioBg3dAssistantFrameStep lightingHost={h}
      activeCameraPreset="" busy={false} lineArtPreview={false} onApplyAtmosphere={apply}
      onCameraPreset={vi.fn()} onZoomCameraBy={vi.fn()} onToggleLineArtPreview={vi.fn()} />;
    const { rerender } = render(step(host));
    const controls = within(screen.getByTestId("scene-assistant-quick-moods"));
    expect(controls.getAllByRole("button")).toHaveLength(4);
    fireEvent.click(controls.getByTestId("scene-assistant-mood-backlight"));
    expect(apply).toHaveBeenCalledOnce();
    const next = applyStudioBg3dWebtoonAtmospherePresetToDocument(host.sceneBaseDocument, "backlight");
    if (!next) throw new Error("역광 프리셋이 필요합니다.");
    rerender(step({ sceneBaseDocument: next }));
    const diagram = within(controls.getByRole("figure", { name: "위에서 본 조명" }));
    expect(diagram.getByText("역광")).toBeDefined();
    expect(diagram.getByText("고도 14°")).toBeDefined();
    expect(diagram.queryByRole("button")).toBeNull();
  });

  it("조명 카드가 안 보이면 시점을 읽지 않고 닫을 때 관찰을 해제한다", () => {
    const disconnect = vi.fn(), readLiveView = vi.fn(() => front);
    let notify: (entries: { isIntersecting: boolean }[]) => void;
    vi.stubGlobal("IntersectionObserver", class {
      constructor(listener: typeof notify) { notify = listener; }
      observe = vi.fn();
      disconnect = disconnect;
    });
    const { unmount } = render(<StudioStageLightingPlan h={{ ...host, cameraNavigation: { readLiveView } }} />);
    expect(readLiveView).not.toHaveBeenCalled();
    act(() => notify([{ isIntersecting: true }]));
    expect(readLiveView).toHaveBeenCalled();
    unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
