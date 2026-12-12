// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  applyStudioBg3dShot, captureStudioBg3dShot, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as defaults,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS, type StudioBg3dShot,
} from "./studio-bg3d-scene-document";
import { stageFramingPreviewKey } from "./useStudioStageFramingPreviews";
import { StudioStageSavedFraming } from "./StudioStageSavedFraming";
import type { StageCameraLensState } from "./studio-unified-stage-inspector-types";

const first: StudioBg3dShot = {
  id: "saved-a", name: "둘이 걷는 장면",
  camera: { fovDegrees: 28, position: [0, 1.4, 5] },
  background: { skyPresetId: "lilac", stageScenery: "skyline" },
  nodeVisibility: [{ nodeId: "actor", visible: false }],
};
const recallButton = () => screen.getByRole("button", { name: "둘이 걷는 장면 구도 불러오기" });
const saveButton = () => screen.getByRole("button", { name: "현재 구도 저장" });

function setup(shots: StudioBg3dShot[] = [first]) {
  const live = { zoom: 1.25, fovDegrees: 50, twoPointLocked: true };
  const apply = vi.fn();
  const h = {
    savedShots: shots,
    immersiveSceneActive: false,
    applySavedShot: vi.fn(),
    captureCurrentFraming: vi.fn(),
    updateCameraLens: vi.fn((update: (camera: StageCameraLensState) => StageCameraLensState) => {
      apply(update(live));
      return true;
    }),
  };
  const onApplied = vi.fn();
  const view = (busy: boolean) => <StudioStageSavedFraming h={h} busy={busy} onApplied={onApplied} />;
  const { rerender } = render(view(false));
  return { h, live, apply, onApplied, refresh: (busy = false) => rerender(view(busy)) };
}

afterEach(cleanup);

describe("장면 도우미의 저장 구도", () => {
  it("정밀 편집에서 컷 전체를 적용할 때는 저장 시 풍경이 없었던 상태까지 기억한다", () => {
    const scene = { ...defaults, background: { ...defaults.background, skyPresetId: "apricot" } };
    const captured = captureStudioBg3dShot(scene, { id: "simple", name: "원경 없음" });
    expect(captured?.shots?.[0].background?.stageScenery).toBe("plain");
    expect(applyStudioBg3dShot(captured, "simple")?.background).not.toHaveProperty("stageScenery");
    const withSkyline = { ...captured, background: { ...scene.background, stageScenery: "skyline" } };
    expect(applyStudioBg3dShot(withSkyline, "simple")?.background.stageScenery).toBe("plain");
  });

  it("구도는 컷의 카메라만 기록해 물체와 배경을 바꿔도 이전 상태를 강제하지 않는다", () => {
    const captured = captureStudioBg3dShot(defaults, { id: "close", name: "주인공" }, "camera");
    const shot = captured?.shots?.[0];
    expect(Object.keys(shot ?? {}).sort()).toEqual(["camera", "id", "name"]);
    expect(shot?.camera).toMatchObject({ ...defaults.camera, twoPointLocked: false });
    const later = { ...captured, background: { ...defaults.background, skyPresetId: "lilac", stageScenery: "park" },
      camera: { ...defaults.camera, fovDegrees: 81 } };
    const recalled = applyStudioBg3dShot(later, "close");
    expect(recalled?.camera.fovDegrees).toBe(defaults.camera.fovDegrees);
    expect(recalled?.background).toEqual(later.background);
  });

  it("현재 구도는 원고의 기존 컷 목록에 저장하고, 다시 쓸 때는 카메라만 한 번 바꾼다", () => {
    const { h, live, apply, onApplied, refresh } = setup([]);
    fireEvent.click(saveButton());
    expect(h.captureCurrentFraming).toHaveBeenCalledOnce();
    h.savedShots = [first];
    refresh();
    fireEvent.click(recallButton());
    expect(apply).toHaveBeenCalledExactlyOnceWith({ ...live, ...first.camera });
    expect(h.applySavedShot).not.toHaveBeenCalled();
    expect(onApplied).toHaveBeenCalledOnce();
  });

  it("최신 수동 촬영분과 저장 시 이미지를 구분하고, 없으면 방향과 높이를 표시한다", () => {
    const shot: StudioBg3dShot = { ...first, camera: { ...first.camera, target: [0, 1, 0] } };
    const { h, refresh } = setup([shot]);
    const diagram = () => recallButton().querySelector("svg path[transform]")?.getAttribute("transform");
    const source = () => recallButton().querySelector("img")?.getAttribute("src");
    expect(diagram()).toBe("rotate(0 20 20)");
    expect(recallButton().textContent).toContain("28°");
    const manual = { shotId: shot.id, url: "blob:manual", stale: false };
    const local = { shotId: stageFramingPreviewKey(shot), url: "blob:local" };
    const refreshSequence = vi.fn(), remove = vi.fn();
    Object.assign(h, { shotThumbnails: { images: [manual], refresh: refreshSequence, remove },
      framingPreviews: { images: [local], remove } });
    refresh();
    expect(source()).toBe("blob:manual");
    manual.stale = true;
    refresh();
    expect(source()).toBe("blob:local");
    h.savedShots = [{ ...shot, camera: { ...shot.camera, position: [-5, 3, 0] } }];
    refresh();
    expect(source()).toBeUndefined();
    expect(diagram()).toBe("rotate(90 20 20)");
    expect(refreshSequence).not.toHaveBeenCalled();
    expect(h.updateCameraLens).not.toHaveBeenCalled();
  });

  it("화자가 화면에서 서 있는 방향과 비율을 표시하고 성공한 구도만 한 번 복사한다", () => {
    const shot: StudioBg3dShot = { ...first, output: { exportAspectRatio: 9 / 16 },
      dialogue: { actorKeys: ["a", "b"], subject: "first", firstOnLeft: false } };
    const { h, refresh } = setup([shot]);
    const request = vi.fn(), remove = vi.fn();
    const direction = () => recallButton().querySelector("svg")?.getAttribute("data-framing");
    const images: { shotId: string; url: string }[] = [];
    Object.assign(h, { framingPreviews: { images, request, remove } });
    expect(direction()).toBe("right");
    expect(recallButton().textContent).toContain("9:16");
    h.updateCameraLens.mockReturnValueOnce(false);
    fireEvent.click(recallButton());
    expect(request).not.toHaveBeenCalled();
    for (const [subject, side] of [["both", "both"], ["second", "left"]] as const) {
      h.savedShots = [{ ...shot, dialogue: { actorKeys: ["a", "b"], firstOnLeft: false, subject } }];
      refresh();
      expect(direction()).toBe(side);
    }
    fireEvent.click(recallButton());
    expect(request).toHaveBeenCalledExactlyOnceWith(shot.id);
    images.push({ shotId: stageFramingPreviewKey(shot), url: "blob:opened" });
    refresh();
    expect(recallButton().querySelector("img")?.getAttribute("src")).toBe("blob:opened");
    fireEvent.click(recallButton());
    expect(request).toHaveBeenCalledOnce();
    h.savedShots = [{ ...shot, output: { exportAspectRatio: 1 } }];
    refresh();
    expect(direction()).toBe("right");
    expect(recallButton().textContent).toContain("1:1");
  });

  it("도우미 화면이 갱신되기 전에 삭제되거나 변경된 컷의 옛 카메라를 적용하지 않는다", () => {
    const { h, live, apply, refresh } = setup();
    h.savedShots = [];
    fireEvent.click(recallButton());
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("저장된 구도");
    expect(screen.queryByRole("button", { name: /구도 불러오기/u })).toBeNull();
    h.savedShots = [first];
    refresh();
    h.savedShots = [{ ...first, camera: { projection: "orthographic", zoom: 2.5 } }];
    fireEvent.click(recallButton());
    expect(apply).toHaveBeenCalledExactlyOnceWith({ ...live, projection: "orthographic", zoom: 2.5 });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("캡처 중이거나 몰입 화면에서는 카메라와 저장 컷 목록을 유지한다", () => {
    const { h, refresh } = setup();
    refresh(true);
    fireEvent.click(saveButton());
    fireEvent.click(recallButton());
    h.immersiveSceneActive = true;
    refresh();
    fireEvent.click(saveButton());
    fireEvent.click(recallButton());
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    expect(h.captureCurrentFraming).not.toHaveBeenCalled();
  });

  it("전체 컷 한도와 카메라 없는 컷을 구분하고, 호스트에서 거절하면 성공으로 표시하지 않는다", () => {
    const { h, onApplied } = setup([first, ...Array.from({ length: STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS - 1 },
      (_, n) => ({ id: "light-" + n, name: "조명 " + n }))]);
    expect(saveButton().hasAttribute("disabled")).toBe(true);
    const light = screen.getByRole("button", { name: "조명 1 구도 불러오기" });
    expect(light.hasAttribute("disabled")).toBe(true);
    h.updateCameraLens.mockReturnValueOnce(false);
    fireEvent.click(recallButton());
    expect(screen.getByRole("status").textContent).toContain("카메라 작업");
    expect(onApplied).not.toHaveBeenCalled();
  });
});
