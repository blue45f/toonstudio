// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { StudioBg3dAtmospherePanel } from "./StudioBg3dAtmospherePanel";
import { StudioBg3dSpatialStoryboardLauncher } from "./StudioBg3dSpatialStoryboardLauncher";
import { createStudioBg3dWorkbenchHostPorts } from "./studio-bg3d-workbench-host-ports";
import { readStudioBg3dAtmosphereSun } from "./studio-bg3d-atmosphere-command";
import { createAtmosphereFixture } from "./studio-bg3d-atmosphere.test-fixture";
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

class TestPointerEvent extends MouseEvent {
  readonly pointerId: number;
  readonly isPrimary: boolean;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init); this.pointerId = init.pointerId ?? 1; this.isPrimary = init.isPrimary ?? true;
  }
}
beforeAll(() => vi.stubGlobal("PointerEvent", TestPointerEvent));
afterAll(() => vi.unstubAllGlobals());
afterEach(cleanup);

function connected() {
  const f = createAtmosphereFixture();
  const view = render(<StudioBg3dAtmospherePanel ports={f.ports()} />);
  return { ...f, ...view, refresh: () => view.rerender(<StudioBg3dAtmospherePanel ports={f.ports()} />) };
}
function elevation() { return screen.getByRole("slider", { name: "태양 고도 (Elevation)" }); }

describe("기상 패널의 실제 정본 조작", () => {
  it("연결되지 않은 패널은 이유를 표시하고 모든 변경 조작을 비활성화한다", () => {
    render(<StudioBg3dAtmospherePanel />);
    expect(screen.getByRole("region", { name: "하늘·기상 조명 (12종)" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("현재 장면을 편집할 수 있을 때");
    for (const button of screen.getAllByRole("button")) expect((button as HTMLButtonElement).disabled).toBe(true);
    for (const slider of screen.getAllByRole("slider")) expect((slider as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByTestId("bg3d-atmosphere-height-fog-readout")).toBeNull();
    expect(screen.getByText(/비·눈·구름·오로라·높이 안개는 적용하지 않아요/)).toBeTruthy();
  });

  it("프리셋 선택은 현재 문서를 변경하고 새 정본에서만 선택 표시를 읽는다", () => {
    const f = connected();
    const button = screen.getByTestId("bg3d-atmosphere-preset-golden-hour");
    expect(button.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button);
    expect(f.commit).toHaveBeenCalledOnce();
    expect(f.read().lighting.key.color).toBe("#ffb703");
    f.refresh();
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("bg3d-atmosphere-scene-readout").textContent).toContain("#ffd166");
    expect(button.className).toContain("min-h-11");
    expect(elevation().className).toContain("h-11");
    expect(button.getAttribute("aria-describedby")).toBeTruthy();
  });

  it("태양 드래그 중에는 저장하지 않고 놓을 때 한 번만 변경하며 undo/redo한다", () => {
    const f = connected(), before = f.read();
    const slider = elevation();
    fireEvent.pointerDown(slider, { button: 0 });
    fireEvent.change(slider, { target: { value: "40" } });
    fireEvent.change(slider, { target: { value: "65" } });
    expect((slider as HTMLInputElement).value).toBe("65");
    expect(f.read()).toBe(before);
    expect(f.commit).not.toHaveBeenCalled();
    fireEvent.pointerUp(slider, { button: 0 });
    f.refresh();
    expect(f.commit).toHaveBeenCalledOnce();
    expect(f.history.historyIndexRef.current).toBe(1);
    expect(readStudioBg3dAtmosphereSun(f.read()).elevationDeg).toBeCloseTo(65);
    const after = f.read();
    f.restore("undo"); f.refresh();
    expect(f.read()).toEqual(before);
    expect(Number((slider as HTMLInputElement).value)).toBeCloseTo(readStudioBg3dAtmosphereSun(before).elevationDeg);
    f.restore("redo"); f.refresh();
    expect(f.read()).toEqual(after);
  });

  it("키보드 연속 조작도 키를 놓을 때 한 번만 저장한다", () => {
    const f = connected(), slider = elevation();
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    fireEvent.change(slider, { target: { value: "30" } });
    fireEvent.change(slider, { target: { value: "31" } });
    expect(f.commit).not.toHaveBeenCalled();
    fireEvent.keyUp(slider, { key: "ArrowRight" });
    expect(f.commit).toHaveBeenCalledOnce();
    expect(readStudioBg3dAtmosphereSun(f.read()).elevationDeg).toBeCloseTo(31);
  });

  it.each(["escape", "blur", "pointercancel", "window-blur"] as const)("%s로 초안을 취소하면 장면과 history가 바뀌지 않는다", (kind) => {
    const f = connected(), before = f.read(), slider = elevation();
    fireEvent.pointerDown(slider, { button: 0 });
    fireEvent.change(slider, { target: { value: "70" } });
    if (kind === "escape") fireEvent.keyDown(slider, { key: "Escape" });
    if (kind === "blur") fireEvent.blur(slider);
    if (kind === "pointercancel") fireEvent.pointerCancel(slider);
    if (kind === "window-blur") fireEvent.blur(window);
    fireEvent.pointerUp(slider, { button: 0 });
    expect(f.commit).not.toHaveBeenCalled();
    expect(f.read()).toBe(before);
    expect(f.history.historyIndexRef.current).toBe(0);
    expect(Number((slider as HTMLInputElement).value)).toBeCloseTo(readStudioBg3dAtmosphereSun(before).elevationDeg);
  });

  it.each(["document", "revision", "session"] as const)("%s 교체 때 초안을 버리고 새 장면에 쓰지 않는다", (kind) => {
    const f = connected(), slider = elevation();
    fireEvent.pointerDown(slider, { button: 0 });
    fireEvent.change(slider, { target: { value: "70" } });
    if (kind === "document") f.replace(createDefaultStudioBg3dSceneDocument());
    if (kind === "revision") f.source.current = { ...f.source.current, revision: f.source.current.revision + 1 };
    if (kind === "session") f.session.current = {};
    const current = f.read();
    f.refresh();
    fireEvent.pointerUp(slider, { button: 0 });
    expect(f.commit).not.toHaveBeenCalled();
    expect(f.read()).toBe(current);
    expect(Number((slider as HTMLInputElement).value)).not.toBe(70);
  });

  it("취소 뒤 이어진 같은 드래그 입력이 초안을 다시 시작하지 않는다", () => {
    const f = connected(), slider = elevation();
    fireEvent.pointerDown(slider, { pointerId: 1, button: 0 });
    fireEvent.change(slider, { target: { value: "70" } });
    fireEvent.keyDown(slider, { key: "Escape" });
    fireEvent.change(slider, { target: { value: "80" } });
    fireEvent.pointerUp(slider, { pointerId: 1, button: 0 });
    expect(f.commit).not.toHaveBeenCalled();
  });

  it("다른 포인터의 놓기 이벤트는 진행 중인 태양 조작을 확정하지 않는다", () => {
    const f = connected(), slider = elevation();
    fireEvent.pointerDown(slider, { pointerId: 1, button: 0 });
    fireEvent.change(slider, { target: { value: "70" } });
    fireEvent.pointerUp(slider, { pointerId: 2, button: 0 });
    expect(f.commit).not.toHaveBeenCalled();
    fireEvent.pointerUp(slider, { pointerId: 1, button: 0 });
    expect(f.commit).toHaveBeenCalledOnce();
  });

  it.each(["pointer", "keyboard", "compass"] as const)("%s로 같은 값을 눌렀다 놓으면 undo 항목을 만들지 않는다", (kind) => {
    const f = connected(), before = f.read(), slider = elevation();
    if (kind === "pointer") { fireEvent.pointerDown(slider, { button: 0 }); fireEvent.pointerUp(slider, { button: 0 }); }
    if (kind === "keyboard") { fireEvent.keyDown(slider, { key: "End" }); fireEvent.keyUp(slider, { key: "End" }); }
    if (kind === "compass") {
      const compass = screen.getByTestId("bg3d-atmosphere-sun-compass");
      const knob = screen.getByTestId("bg3d-atmosphere-sun-knob");
      vi.spyOn(compass, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 104, 104));
      Object.defineProperty(compass, "setPointerCapture", { value: vi.fn() });
      const point = { button: 0, clientX: Number(knob.getAttribute("cx")), clientY: Number(knob.getAttribute("cy")) };
      fireEvent.pointerDown(compass, point); fireEvent.pointerUp(compass, point);
    }
    expect(f.commit).not.toHaveBeenCalled();
    expect(f.read()).toBe(before);
    expect(f.history.historyIndexRef.current).toBe(0);
  });

  it("태양을 움직였다 시작 값으로 돌려놓은 입력도 undo를 만들지 않는다", () => {
    const f = connected(), slider = elevation();
    const start = (slider as HTMLInputElement).value;
    fireEvent.pointerDown(slider, { button: 0 });
    fireEvent.change(slider, { target: { value: "70" } });
    fireEvent.change(slider, { target: { value: start } });
    fireEvent.pointerUp(slider, { button: 0 });
    expect(f.commit).not.toHaveBeenCalled();
  });

  it("다른 포인터의 이동·취소·capture 해제는 컴퍼스 초안을 바꾸거나 취소하지 않는다", () => {
    const f = connected(), compass = screen.getByTestId("bg3d-atmosphere-sun-compass");
    vi.spyOn(compass, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 104, 104));
    Object.defineProperty(compass, "setPointerCapture", { value: vi.fn() });
    fireEvent.pointerDown(compass, { pointerId: 1, button: 0, clientX: 71, clientY: 52 });
    for (const isPrimary of [false, true]) fireEvent.pointerMove(compass, { pointerId: 2, isPrimary, clientX: 52, clientY: 52 });
    fireEvent.pointerCancel(compass, { pointerId: 2 });
    fireEvent.lostPointerCapture(compass, { pointerId: 2 });
    fireEvent.pointerUp(compass, { pointerId: 2 });
    expect(f.commit).not.toHaveBeenCalled();
    fireEvent.pointerUp(compass, { pointerId: 1 });
    expect(f.commit).toHaveBeenCalledOnce();
    const sun = readStudioBg3dAtmosphereSun(f.read());
    expect(sun.azimuthDeg).toBeCloseTo(90);
    expect(sun.elevationDeg).toBeCloseTo(0);
  });

  it("장면을 바꾸면 이전 장면의 성공 안내를 표시하지 않는다", () => {
    const f = connected();
    fireEvent.click(screen.getByTestId("bg3d-atmosphere-preset-golden-hour"));
    expect(screen.getByText("기상 조명을 현재 장면과 컷에 반영했어요.")).toBeTruthy();
    f.replace(createDefaultStudioBg3dSceneDocument()); f.refresh();
    expect(screen.queryByText("기상 조명을 현재 장면과 컷에 반영했어요.")).toBeNull();
  });

  it("캡처 잠금과 커밋 거절을 성공 안내나 선택 상태로 바꾸지 않는다", () => {
    const f = connected(), before = f.read(), slider = elevation();
    fireEvent.pointerDown(slider, { button: 0 });
    fireEvent.change(slider, { target: { value: "70" } });
    f.capture.current = true;
    fireEvent.pointerUp(slider, { button: 0 });
    expect(f.commit).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("진행 중인");
    f.capture.current = false; f.state.accept = false; f.refresh();
    fireEvent.click(screen.getByTestId("bg3d-atmosphere-preset-golden-hour"));
    expect(screen.getByRole("alert").textContent).toContain("변경을 반영하지 못했어요");
    expect(screen.getByTestId("bg3d-atmosphere-preset-golden-hour").getAttribute("aria-pressed")).toBe("false");
    expect(f.read()).toBe(before);
    expect(screen.queryByText("기상 조명을 현재 장면과 컷에 반영했어요.")).toBeNull();
  });

  it("컴퍼스도 실제 포인터 초안을 놓을 때만 정본에 적용한다", () => {
    const f = connected(), compass = screen.getByTestId("bg3d-atmosphere-sun-compass");
    vi.spyOn(compass, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 104, 104));
    Object.defineProperty(compass, "setPointerCapture", { value: vi.fn() });
    fireEvent.pointerDown(compass, { button: 0, clientX: 52, clientY: 52 });
    expect(f.commit).not.toHaveBeenCalled();
    fireEvent.pointerUp(compass, { button: 0, clientX: 52, clientY: 52 });
    expect(f.commit).toHaveBeenCalledOnce();
    expect(f.read().lighting.key.direction).toEqual([0, 1, 0]);
  });

  it("마운트 해제는 미확정 입력을 저장하지 않는다", () => {
    const f = connected();
    fireEvent.pointerDown(elevation(), { button: 0 });
    fireEvent.change(elevation(), { target: { value: "70" } });
    f.unmount();
    expect(f.commit).not.toHaveBeenCalled();
  });

  it("실제 launcher를 열고 Hub의 기상 탭에서 장면을 변경할 수 있다", async () => {
    const f = createAtmosphereFixture();
    const view = render(<StudioBg3dSpatialStoryboardLauncher {...createStudioBg3dWorkbenchHostPorts(f.host)} />);
    // 실제 지연 모듈을 요청한 뒤 동일한 import가 끝날 때까지 기다린다.
    await act(async () => {
      fireEvent.click(screen.getByTestId("bg3d-advanced-workbench-launcher-toggle"));
      await import("./StudioBg3dAdvancedWorkbenchHub");
    });
    fireEvent.click(await screen.findByTestId("bg3d-workbench-tab-atmosphere", {}, { timeout: 20_000 }));
    fireEvent.click(screen.getByTestId("bg3d-atmosphere-preset-golden-hour"));
    expect(f.commit).toHaveBeenCalledOnce();
    expect(f.read().background.fogNear).toBe(5);
    await act(async () => view.rerender(<StudioBg3dSpatialStoryboardLauncher {...createStudioBg3dWorkbenchHostPorts(f.host)} />));
    expect(screen.getByTestId("bg3d-atmosphere-preset-golden-hour").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText(/기상 미리보기:/)).toBeNull();
  }, 30_000);
});
