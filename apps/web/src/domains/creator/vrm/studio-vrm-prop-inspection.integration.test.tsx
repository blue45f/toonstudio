// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { PerspectiveCamera } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { afterEach, expect, it, vi } from "vitest";

import { createStudioVrmDetailCamera } from "./studio-vrm-detail-camera";
import { openStudio } from "./studio-vrm-pose-history.test-fixture";
import { createPropInstance } from "./studio-vrm-props";
import { StudioVrmPoserPanelBodyC } from "./StudioVrmPoserPanelBodyC";

import { useI18n } from "@/shared/lib/i18n";

const language = useI18n.getState().lang;
afterEach(() => { useI18n.setState({ lang: language }); });

/** 고급 편집의 실제 호스트와 카메라를 연결하고 GPU에 그리는 과정만 생략한다. */
async function openPropEditor() {
  useI18n.setState({ lang: "ko" });
  const { h, vrm } = await openStudio({ withDocument: false });
  const pencil = createPropInstance("pencil", "pencil");
  const phone = createPropInstance("smartphone", "phone");
  const glasses = createPropInstance("glasses", "glasses");
  if (!pencil?.rig || !phone || !glasses) throw new Error("양손 소품과 안경이 필요합니다.");
  act(() => {
    h().setActiveCameraId("custom");
    h().handlePanelTabChange("props");
    h().setVrmPropItems([{ ...pencil, bone: "leftHand" }, phone, glasses]);
    h().setSelectedVrmPropUid(pencil.uid);
  });
  const camera = new PerspectiveCamera(41, 168 / 273, 0.08, 35);
  camera.position.set(0.36, 1.24, 2.6);
  camera.zoom = 1.15;
  camera.updateProjectionMatrix();
  const orbit = new OrbitControls(camera);
  orbit.target.set(0.1, 0.8, -0.15);
  orbit.minDistance = 1.3;
  orbit.maxDistance = 5.2;
  orbit.update();
  const detail = createStudioVrmDetailCamera(camera, orbit, vrm, vi.fn());
  const inspect = vi.spyOn(detail, "inspect");
  h().handleViewportReady({ detailView: detail, readCamera: detail.readCamera, zoomBy: vi.fn(), restoreCamera: vi.fn() });
  const frame = () => [...camera.position.toArray(), ...camera.quaternion.toArray(), ...orbit.target.toArray(),
    camera.fov, camera.zoom, camera.near, camera.far, orbit.minDistance, orbit.maxDistance];
  const original = frame();
  const stored = detail.readCamera();
  const panel = render(<StudioVrmPoserPanelBodyC h={h()} />);
  const refresh = () => panel.rerender(<StudioVrmPoserPanelBodyC h={h()} />);
  const button = (name: string) => screen.getByRole("button", { name });
  const zoom = () => fireEvent.click(button("연필 부착부 확대 확인"));
  const expectOriginal = () => {
    expect(detail.active).toBe(false);
    expect(frame()).toEqual(original);
    expect(detail.readCamera()).toEqual(stored);
  };
  return { h, orbit, detail, inspect, stored, original, frame, panel, refresh, button, zoom, expectOriginal };
}

it("손끝을 확인하고 연필을 뒤집어도 저장 구도는 그대로이고, 같은 버튼·시점 초기화·삽입 직전에 복원한다", async () => {
  const { h, detail, inspect, stored, original, frame, refresh, button, zoom, expectOriginal } = await openPropEditor();
  const control = button("연필 부착부 확대 확인");
  control.focus();
  zoom();
  expect(inspect).toHaveBeenCalledExactlyOnceWith("inspectLeftHand", expect.any(Function), "grip");
  expect(frame()).not.toEqual(original);
  expect(h().viewportApiRef.current?.readCamera()).toEqual(stored);
  expect(h().activeCameraId).toBe("custom");
  expect(button("원래 구도로 돌아가기")).toBe(control);
  expect(document.activeElement).toBe(control);
  const enlarged = frame();
  fireEvent.click(screen.getByRole("switch", { name: "연필심 쪽 잡기" }));
  refresh();
  expect(h().vrmPropItems[0].rig?.anchorId).toBe("primary");
  expect(frame()).toEqual(enlarged);
  expect(detail.readCamera()).toEqual(stored);
  fireEvent.click(button("원래 구도로 돌아가기"));
  expectOriginal();
  zoom();
  act(() => { h().handleViewReset(); });
  expectOriginal();
  zoom();
  act(() => { expect(h().acquireVrmCaptureOperation("insert")).toBe(true); });
  expectOriginal();
  zoom();
  expectOriginal();
  h().releaseVrmCaptureOperation("insert");
  expect(inspect).toHaveBeenCalledTimes(3);
  expect(h().activeCameraId).toBe("custom");
}, 60_000);

it("확대 중 뷰포트가 교체되면 이전 카메라만 복원하고 새 카메라를 건드리지 않는다", async () => {
  const { h, panel, refresh, zoom, expectOriginal, button } = await openPropEditor();
  zoom();
  const previous = h().viewportApiRef.current;
  if (!previous) throw new Error("교체할 카메라가 필요합니다.");
  const camera = { active: true, inspect: vi.fn(), restore: vi.fn() };
  act(() => { h().handleViewportReady({ ...previous, detailView: camera }); });
  refresh();
  expectOriginal();
  expect(button("연필 부착부 확대 확인")).toBeDefined();
  panel.unmount();
  expect(camera.restore).not.toHaveBeenCalled();
}, 60_000);

it("부착 손·선택 소품·탭·카메라가 바뀌거나 패널이 닫히면 해당 확대만 끝낸다", async () => {
  const { h, inspect, panel, refresh, button, zoom, expectOriginal } = await openPropEditor();
  zoom();
  fireEvent.change(screen.getByRole("combobox", { name: "부착 부위" }), { target: { value: "rightHand" } });
  refresh();
  expect(h().vrmPropItems[0].bone).toBe("rightHand");
  expectOriginal();
  zoom();
  expect(inspect).toHaveBeenLastCalledWith("inspectRightHand", expect.any(Function), "grip");
  fireEvent.click(screen.getByRole("button", { name: /^스마트폰 왼손/u }));
  refresh();
  expectOriginal();
  fireEvent.click(button("스마트폰 부착부 확대 확인"));
  act(() => { h().handlePanelTabChange("scene"); });
  refresh();
  expectOriginal();
  act(() => { h().handlePanelTabChange("props"); });
  refresh();
  fireEvent.click(button("스마트폰 부착부 확대 확인"));
  act(() => { h().setActiveCameraId("threeQuarter"); });
  refresh();
  expectOriginal();
  expect(h().activeCameraId).toBe("threeQuarter");
  fireEvent.click(button("스마트폰 부착부 확대 확인"));
  panel.unmount();
  expectOriginal();
}, 60_000);

it("잠금과 확대 실패 뒤 다시 시도할 수 있고 머리 소품은 기존 카메라 프리셋을 사용한다", async () => {
  const { h, inspect, panel, orbit, button, refresh, zoom, expectOriginal } = await openPropEditor();
  panel.rerender(<StudioVrmPoserPanelBodyC h={{ ...h(), isSharingPose: true }} />);
  expect(button("연필 부착부 확대 확인")).toHaveProperty("disabled", true);
  zoom();
  expect(inspect).not.toHaveBeenCalled();
  refresh();
  orbit.enabled = false;
  zoom();
  expectOriginal();
  expect(screen.getByRole("alert").textContent).toContain("손 위치를 확인하지 못했어요");
  orbit.enabled = true;
  zoom();
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(button("원래 구도로 돌아가기"));
  act(() => { h().setSelectedVrmPropUid("glasses"); });
  refresh();
  fireEvent.click(button("안경 부착부 확대 확인"));
  expect(h().activeCameraId).toBe("closeup");
  expect(inspect).toHaveBeenCalledTimes(2);
  expectOriginal();
  panel.unmount();
}, 60_000);
