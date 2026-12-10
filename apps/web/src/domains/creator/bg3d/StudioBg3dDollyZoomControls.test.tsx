// @vitest-environment jsdom
import { useSyncExternalStore } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StudioBg3dDollyZoomControls } from "./StudioBg3dDollyZoomControls";
import { createStudioBg3dDollyZoomFixture } from "./studio-bg3d-dolly-zoom.test-fixture";

afterEach(cleanup);
function Harness({ fixture, disabled = false }: { readonly fixture: ReturnType<typeof createStudioBg3dDollyZoomFixture>; readonly disabled?: boolean }) {
  const { controller } = fixture, state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  return <StudioBg3dDollyZoomControls dollyZoom={{ controller, state, active: state.phase !== "idle", disabled,
    isActive: controller.isActive, cancel: controller.cancel, onViewportReady: () => {} }} />;
}
describe("고정점 돌리 줌의 연결된 조작 버튼", () => {
  it("44px 버튼으로 모드를 시작하고 중앙 표면·미세 조절·확정을 실제 컨트롤러로 보낸다", () => {
    const f = createStudioBg3dDollyZoomFixture(); f.controller.connectPicker({}, () => [0, 1, 0]); render(<Harness fixture={f} />);
    const start = screen.getByRole("button", { name: "고정점 돌리 줌" }); expect(start.className).toContain("min-h-11"); expect(start.className).toContain("min-w-11");
    fireEvent.click(start); expect(screen.getByRole("button", { name: "돌리 줌 취소 · Esc" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "화면 중앙을 고정점으로 선택" })); fireEvent.click(screen.getByRole("button", { name: "화각 넓히기" }));
    expect(screen.getByLabelText("돌리 줌 화각").textContent).toBe("52.0°"); expect(f.commit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "돌리 줌 적용" })); expect(f.commit).toHaveBeenCalledOnce(); expect(screen.getByRole("button", { name: "고정점 돌리 줌" }).getAttribute("aria-pressed")).toBe("false");
  });
  it("새 진입은 잠그되 이미 시작한 모드의 취소 버튼은 잠그지 않는다", () => {
    const f = createStudioBg3dDollyZoomFixture(), ui = render(<Harness fixture={f} disabled />);
    expect(screen.getByRole("button", { name: "고정점 돌리 줌" }).hasAttribute("disabled")).toBe(true);
    ui.rerender(<Harness fixture={f} />); fireEvent.click(screen.getByRole("button", { name: "고정점 돌리 줌" })); ui.rerender(<Harness fixture={f} disabled />);
    const cancel = screen.getByRole("button", { name: "돌리 줌 취소 · Esc" }); expect(cancel.hasAttribute("disabled")).toBe(false); fireEvent.click(cancel); expect(f.controller.isActive()).toBe(false);
  });
  it("중앙에 표면이 없으면 구도를 움직이지 않고 읽을 수 있는 안내를 낸다", () => {
    const f = createStudioBg3dDollyZoomFixture(), before = f.read(); render(<Harness fixture={f} />);
    fireEvent.click(screen.getByRole("button", { name: "고정점 돌리 줌" })); fireEvent.click(screen.getByRole("button", { name: "화면 중앙을 고정점으로 선택" }));
    expect(screen.getByRole("status").textContent).toContain("고정할 표면이 없어요"); expect(f.read()).toEqual(before); expect(f.commit).not.toHaveBeenCalled();
  });
});
