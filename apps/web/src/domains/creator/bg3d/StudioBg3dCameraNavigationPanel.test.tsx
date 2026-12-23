// @vitest-environment jsdom
import { useSyncExternalStore } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
  isStudioSpatialCameraFollowEnabled,
  resetStudioSpatialPoseBridgeForTests,
  setStudioSpatialCameraFollowEnabled,
} from "../live/studio-live-spatial-pose-bridge";
import { StudioBg3dCameraNavigationPanel } from "./StudioBg3dCameraNavigationPanel";
import { createCameraNavigationFixture } from "./studio-bg3d-camera-navigation.test-fixture";
import type { StudioBg3dCameraNavigation } from "./useStudioBg3dCameraNavigation";

afterEach(() => {
  cleanup();
  resetStudioSpatialPoseBridgeForTests();
});
function Harness({ navigation }: { readonly navigation: StudioBg3dCameraNavigation }) {
  const state = useSyncExternalStore(navigation.controller.subscribe, navigation.controller.getSnapshot);
  return <StudioBg3dCameraNavigationPanel navigation={{ ...navigation, state }} />;
}
function pointer(type: string, clientX: number, clientY: number, pointerId = 1): Event {
  return Object.assign(new MouseEvent(type, { button: 0, clientX, clientY, bubbles: true, cancelable: true }), { pointerId, pointerType: "mouse" });
}
describe("키보드·터치로 사용할 수 있는 카메라 지도", () => {
  it("실제 지도 클릭/드래그와 화살표 이동을 같은 camera history로 기록하고 Esc는 복원한다", () => {
    const f = createCameraNavigationFixture(); f.controller.connect(f.owner); f.frames(); const before = f.read();
    const mounted = render(<Harness navigation={f.navigation} />);
    fireEvent.click(screen.getByRole("button", { name: "미니맵" }));
    const map = screen.getByRole("button", { name: /카메라 위치 지도/ });
    vi.spyOn(map, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 200));
    fireEvent(map, pointer("pointerdown", 40, 50)); const clicked = f.read(); fireEvent(map, pointer("pointermove", 60, 80));
    f.read().position.forEach((value, index) => expect(value).toBeCloseTo(clicked.position[index], 12));
    expect(f.read().target).not.toEqual(clicked.target);
    expect(f.camera.getWorldDirection(new Vector3()).x).toBeGreaterThan(0); expect(f.camera.getWorldDirection(new Vector3()).z).toBeGreaterThan(0);
    expect(f.controls.target.distanceTo(f.camera.position)).toBeCloseTo(Math.hypot(...clicked.position.map((value, index) => value - clicked.target[index])), 12);
    expect(f.read().position).not.toEqual(before.position); expect(f.controller.getSnapshot().count).toBe(1);
    fireEvent.keyDown(map, { key: "Escape" }); act(() => f.frames(200, 8));
    f.read().position.forEach((value, i) => expect(value).toBeCloseTo(before.position[i], 10)); expect(f.controller.getSnapshot().count).toBe(1);
    fireEvent(map, pointer("pointerdown", 120, 40)); fireEvent(map, pointer("pointerup", 120, 40)); act(() => f.frames(500, 8));
    expect(f.controller.getSnapshot().count).toBe(2); expect(f.read().position[1]).toBeCloseTo(before.position[1], 10);
    const currentX = f.read().position[0]; fireEvent.keyDown(map, { key: "ArrowRight", shiftKey: true }); act(() => f.frames(800, 8));
    expect(f.read().position[0]).toBeGreaterThan(currentX); expect(f.controller.getSnapshot().count).toBe(3);
    fireEvent.click(map, { detail: 0 }); act(() => f.frames(1_100, 8));
    expect(f.controller.getSnapshot().count).toBe(4); expect(f.read().position[1]).toBeCloseTo(before.position[1], 10);
    const turnStart = f.read(); fireEvent.keyDown(map, { key: "e" }); act(() => f.frames(1_400, 8));
    f.read().position.forEach((value, index) => expect(value).toBeCloseTo(turnStart.position[index], 12));
    expect(f.read().target).not.toEqual(turnStart.target); expect(f.controller.getSnapshot().count).toBe(5);
    expect(screen.getByRole("button", { name: "이전 시점 · Alt+X" }).className).toContain("min-h-11");
    mounted.unmount(); f.controls.dispose();
  });

  it("현재 높이 필터를 표시하고 지원하지 않는 뷰포트를 명확하게 잠근다", () => {
    const f = createCameraNavigationFixture(); f.controller.connect(f.owner); f.frames();
    f.controller.setMap({ footprints: [{ id: "low", min: [0, 0, 0], max: [1, 1, 1] }], truncated: false });
    const mounted = render(<Harness navigation={f.navigation} />);
    fireEvent.click(screen.getByRole("button", { name: "미니맵" })); expect(mounted.container.querySelectorAll("svg rect")).toHaveLength(1);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "height" } }); expect(mounted.container.querySelectorAll("svg rect")).toHaveLength(0);
    expect(screen.getByText("이 높이에 걸친 객체 경계가 없어요.")).toBeTruthy();
    mounted.rerender(<Harness navigation={{ ...f.navigation, unavailableReason: "engine" }} />);
    expect(screen.getByText(/현재 엔진에서는 실행하지 않아요/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "미니맵" }).hasAttribute("disabled")).toBe(true);
    mounted.unmount(); f.controls.dispose();
  });

  it("높이 고정은 지도 평면만 유지하고 실제 카메라는 다른 높이로 이동할 수 있다", () => {
    const f = createCameraNavigationFixture(); f.controller.connect(f.owner); f.frames();
    f.controller.setMap({ footprints: [
      { id: "middle", min: [0, 2, 0], max: [1, 4, 1] },
      { id: "upper-a", min: [2, 4.5, 0], max: [3, 6, 1] },
      { id: "upper-b", min: [4, 4.5, 0], max: [5, 6, 1] },
    ], truncated: false });
    const mounted = render(<Harness navigation={f.navigation} />);
    fireEvent.click(screen.getByRole("button", { name: "미니맵" })); fireEvent.change(screen.getByRole("combobox"), { target: { value: "height" } });
    expect(mounted.container.querySelectorAll("svg rect")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /미니맵 높이 고정 ·/ }));
    const previous = f.read(); act(() => { f.apply({ ...previous, position: [2, 5, 10], target: [0, 3, 0] }); f.frames(300, 8); });
    expect(f.read().position[1]).toBeCloseTo(5); expect(f.controller.getSnapshot().mapHeight).toBeCloseTo(3);
    expect(mounted.container.querySelectorAll("svg rect")).toHaveLength(1);
    const unlock = screen.getByRole("button", { name: /미니맵 높이 고정 해제 · 3.00m/ });
    expect(unlock.getAttribute("aria-pressed")).toBe("true"); expect(unlock.className).toContain("min-h-11"); fireEvent.click(unlock);
    expect(f.controller.getSnapshot().mapHeight).toBeNull(); expect(mounted.container.querySelectorAll("svg rect")).toHaveLength(2);
    mounted.unmount(); f.dispose();
  });

  it.each(["blur", "mode", "close", "footprints", "escape"] as const)("다른 포인터를 무시하고 %s 때 소유 포인터를 해제한다", reason => {
    const f = createCameraNavigationFixture(); f.controller.connect(f.owner); f.frames();
    const before = f.read(), release = vi.fn();
    const mounted = render(<Harness navigation={f.navigation} />);
    fireEvent.click(screen.getByRole("button", { name: "미니맵" }));
    const map = screen.getByRole("button", { name: /카메라 위치 지도/ });
    vi.spyOn(map, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 200));
    Object.assign(map, { setPointerCapture: vi.fn(), hasPointerCapture: () => true, releasePointerCapture: release });
    fireEvent(map, pointer("pointerdown", 40, 50)); const preview = f.read();
    expect(preview.position).not.toEqual(before.position);
    for (const kind of ["pointerdown", "pointermove", "pointerup", "pointercancel", "lostpointercapture"]) {
      fireEvent(map, pointer(kind, 130, 80, 2));
    }
    expect(f.read()).toEqual(preview); expect(release).not.toHaveBeenCalled();
    if (reason === "blur") fireEvent.blur(window);
    if (reason === "mode") fireEvent.change(screen.getByRole("combobox"), { target: { value: "height" } });
    if (reason === "close") fireEvent.click(screen.getByRole("button", { name: "미니맵" }));
    if (reason === "footprints") act(() => f.controller.setMap({ footprints: [], truncated: false }));
    if (reason === "escape") fireEvent.keyDown(map, { key: "Escape" });
    fireEvent(map, pointer("pointerup", 120, 90)); act(() => f.frames(200, 8));
    expect(release).toHaveBeenCalledExactlyOnceWith(1);
    expect(f.controller.getSnapshot().count).toBe(1);
    f.read().position.forEach((value, i) => expect(value).toBeCloseTo(before.position[i], 10));
    mounted.unmount(); f.dispose();
  });

  it("시점 따라가기 토글이 44x44px 터치 영역·aria-pressed·외부 브리지 동기화를 정확히 반영한다", () => {
    const f = createCameraNavigationFixture(); f.controller.connect(f.owner); f.frames();
    const mounted = render(<Harness navigation={f.navigation} />);

    const toggle = screen.getByRole("button", { name: "시점 따라가기" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.className).toContain("min-h-11");
    expect(toggle.className).toContain("min-w-11");
    expect(toggle.className).toContain("[word-break:keep-all]");
    expect(toggle.className).toContain("motion-reduce:transition-none");
    expect(toggle.className).not.toContain("transition-all");
    expect(isStudioSpatialCameraFollowEnabled()).toBe(false);

    fireEvent.click(toggle);
    expect(isStudioSpatialCameraFollowEnabled()).toBe(true);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.className).toContain("border-accent");

    // 외부에서 브리지 상태를 해제하면 useSyncExternalStore로 버튼도 즉시 갱신된다
    act(() => setStudioSpatialCameraFollowEnabled(false));
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.className).toContain("border-line");

    mounted.unmount(); f.dispose();
  });
});
