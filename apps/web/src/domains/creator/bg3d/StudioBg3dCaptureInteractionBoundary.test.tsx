// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioBg3dCaptureInteractionBoundary } from "./StudioBg3dCaptureInteractionBoundary";

afterEach(cleanup);

describe("촬영 소유자의 미리보기 입력 경계", () => {
  function fixture() {
    const edit = vi.fn(), preview = vi.fn();
    const tree = (busy = false, owner = false, markerCount = 1) => <StudioBg3dCaptureInteractionBoundary
      busy={busy} previewCapture={owner} destructiveBusy={false}>
      <button onClick={edit}>장면 변경</button>
      <div data-testid="preview-path"><div inert data-testid="existing-inert"><button>기존 잠금</button></div>
        <div>{Array.from({ length: markerCount }, (_, index) => <fieldset key={index} data-bg3d-output-preview-interactive="true">
          <button onClick={preview}>미리보기 {index}</button>
        </fieldset>)}</div>
      </div>
    </StudioBg3dCaptureInteractionBoundary>;
    return { tree, edit, preview };
  }

  it("일반 촬영이나 임대 전 pending 요청은 본문 전체를 잠근다", () => {
    const f = fixture(); render(f.tree(true, false));
    expect(screen.getByRole("button", { name: "미리보기 0" }).closest("[inert]")?.hasAttribute("data-bg3d-capture-boundary")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "장면 변경" }));
    fireEvent.click(screen.getByRole("button", { name: "미리보기 0" }));
    expect(f.edit).not.toHaveBeenCalled(); expect(f.preview).not.toHaveBeenCalled();
  });

  it("허용한 fieldset의 조상만 열어 초점을 유지하고 나머지 장면 명령을 막는다", () => {
    const f = fixture(), view = render(f.tree());
    const trigger = screen.getByRole("button", { name: "미리보기 0" }); trigger.focus();
    view.rerender(f.tree(true, true));
    expect(document.activeElement).toBe(trigger); expect(trigger.closest("[inert]")).toBeNull();
    expect(screen.getByRole("button", { name: "장면 변경" }).hasAttribute("inert")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "장면 변경" })); fireEvent.click(trigger);
    expect(f.edit).not.toHaveBeenCalled(); expect(f.preview).toHaveBeenCalledOnce();
    view.rerender(f.tree());
    expect(screen.getByRole("button", { name: "장면 변경" }).closest("[inert]")).toBeNull();
    expect(screen.getByTestId("existing-inert").hasAttribute("inert")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "장면 변경" })); expect(f.edit).toHaveBeenCalledOnce();
  });

  it.each([0, 2])("허용 영역이 %s개면 임대가 있어도 본문을 열지 않는다", markerCount => {
    const f = fixture(), view = render(f.tree(true, true, markerCount));
    expect(view.container.querySelector("[data-bg3d-capture-boundary]")?.hasAttribute("inert")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "장면 변경" })); expect(f.edit).not.toHaveBeenCalled();
  });

  it("미리보기에서 일반 촬영으로 넘어가도 cleanup이 새 전체 잠금을 풀지 않는다", () => {
    const f = fixture(), view = render(f.tree(true, true));
    view.rerender(f.tree(true, false));
    const root = view.container.querySelector("[data-bg3d-capture-boundary]");
    expect(root?.hasAttribute("inert")).toBe(true);
    view.rerender(f.tree(false, false)); expect(root?.hasAttribute("inert")).toBe(false);
  });

  it("촬영 중 새 형제 컨트롤은 observer 전후 모두 편집할 수 없다", async () => {
    const f = fixture(); render(f.tree(true, true));
    const added = document.createElement("button"), invoked = vi.fn(); added.textContent = "늦은 변경";
    added.addEventListener("click", invoked);
    screen.getByTestId("preview-path").append(added);
    fireEvent.click(added); expect(invoked).not.toHaveBeenCalled();
    await act(async () => { await Promise.resolve(); }); expect(added.hasAttribute("inert")).toBe(true);
  });

  it("닫기로 허용 영역이 사라지면 GPU 임대가 끝날 때까지 전체 잠금을 유지한다", async () => {
    const f = fixture(), view = render(f.tree(true, true));
    screen.getByRole("button", { name: "미리보기 0" }).parentElement?.removeAttribute("data-bg3d-output-preview-interactive");
    await act(async () => { await Promise.resolve(); });
    expect(view.container.querySelector("[data-bg3d-capture-boundary]")?.hasAttribute("inert")).toBe(true);
    view.rerender(f.tree(false, false));
    expect(view.container.querySelector("[data-bg3d-capture-boundary]")?.hasAttribute("inert")).toBe(false);
  });
});
