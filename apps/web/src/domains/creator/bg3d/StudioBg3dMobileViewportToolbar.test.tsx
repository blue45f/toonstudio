// @vitest-environment jsdom

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_3D_ACTION_LABELS } from "../scene-3d/viewport-ui/studio-3d-terminology";
import { StudioBg3dMobileViewportToolbar, type StudioBg3dMobileViewportToolbarProps } from "./StudioBg3dMobileViewportToolbar";

import { createStudioBg3dMobileViewportControls } from "./studio-bg3d-mobile-viewport-controls";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));


afterEach(cleanup);

function createProps(overrides: Partial<StudioBg3dMobileViewportToolbarProps> = {}) {
  return {
    transformMode: "translate", transformSpace: "world", lineArtPreview: false,
    snapEnabled: false, compositionGuideActive: false, isQuadView: false,
    controlsDisabled: false, canUndo: false, canRedo: false,
    groundDisabledReason: null, focusDisabledReason: null,
    onUndo: vi.fn(), onRedo: vi.fn(), onSelectTransformMode: vi.fn(),
    onToggleTransformSpace: vi.fn(), onResetCamera: vi.fn(), onToggleLineArtPreview: vi.fn(),
    onGroundSelected: vi.fn(), onFocusSelected: vi.fn(), onToggleSnap: vi.fn(),
    onCycleCompositionGuide: vi.fn(), onToggleQuadView: vi.fn(), ...overrides,
  } satisfies StudioBg3dMobileViewportToolbarProps;
}

describe("모바일 3D 장면 이력 도구", () => {
  it("고정 장면 위에서 도구를 펼치고 스크롤과 좁은 작업 영역에 맞춰 방향과 높이를 바꾼다", () => {
    const view = render(
      <div data-bg3d-professional-workspace="" data-testid="workspace">
        <div data-bg3d-professional-viewport="" data-mobile-scene-pin="true">
          <div data-bg3d-viewport-frame="" data-testid="frame" />
          <StudioBg3dMobileViewportToolbar {...createProps({ canUndo: true })} />
        </div>
      </div>,
    );
    const workspace = view.getByTestId("workspace");
    const toolbar = view.getByTestId("bg3d-mobile-viewport-toolbar");
    const bounds = vi.spyOn(workspace, "getBoundingClientRect").mockReturnValue(new DOMRect(8, 104, 357, 620));
    const anchor = vi.spyOn(toolbar, "getBoundingClientRect").mockReturnValue(new DOMRect(16, 367, 341, 54));
    const trigger = view.getByTestId("bg3d-mobile-viewport-more-btn");
    fireEvent.click(trigger);
    const popover = view.getByTestId("bg3d-mobile-viewport-more-popover");
    expect(trigger.getAttribute("aria-controls")).toBe(popover.id);
    expect(document.activeElement).toBe(view.getByTestId("bg3d-mobile-scene-undo"));
    expect(popover.classList.contains("z-[48]")).toBe(true);
    expect(popover.dataset.side).toBe("above");
    expect(popover.style.maxHeight).toBe("255px");
    Object.defineProperty(popover, "scrollHeight", { value: 210 });
    anchor.mockReturnValue(new DOMRect(16, 142, 341, 54));
    fireEvent.scroll(workspace);
    expect(popover.dataset.side).toBe("below");
    bounds.mockReturnValue(new DOMRect(8, 104, 357, 220));
    fireEvent.resize(window);
    expect(popover.style.maxHeight).toBe("120px");
    fireEvent.scroll(popover);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    vi.spyOn(view.getByTestId("frame"), "getBoundingClientRect").mockReturnValue(new DOMRect(8, 148, 357, 176));
    fireEvent.scroll(workspace);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it.each([
    [STUDIO_3D_ACTION_LABELS.worldAxis, "onToggleTransformSpace"],
    [STUDIO_3D_ACTION_LABELS.groundToFloor, "onGroundSelected"],
    ["선택 맞춤", "onFocusSelected"],
    ["스냅 꺼짐", "onToggleSnap"],
    ["구도 가이드", "onCycleCompositionGuide"],
    ["4분할 뷰", "onToggleQuadView"],
  ] as const)("%s 도구를 누르면 한 번만 실행하고 더보기로 초점을 돌려준다", (label, action) => {
    const props = createProps();
    const view = render(<StudioBg3dMobileViewportToolbar {...props} />);
    const trigger = view.getByTestId("bg3d-mobile-viewport-more-btn");
    const focus = vi.spyOn(trigger, "focus");
    fireEvent.click(trigger);
    expect(document.activeElement).toBe(view.getByRole("button", { name: STUDIO_3D_ACTION_LABELS.worldAxis }));
    const control = view.getByRole("button", { name: label });
    fireEvent.pointerDown(control, { pointerType: "touch" });
    fireEvent.click(control);
    expect(props[action]).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(trigger);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("바깥으로 키보드와 터치가 이동하면 새 대상의 초점을 빼앗지 않는다", () => {
    const view = render(<><StudioBg3dMobileViewportToolbar {...createProps()} /><button type="button">다른 도구</button></>);
    const trigger = view.getByTestId("bg3d-mobile-viewport-more-btn");
    const outside = view.getByRole("button", { name: "다른 도구" });
    fireEvent.click(trigger);
    act(() => outside.focus());
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(outside);
    fireEvent.click(trigger);
    fireEvent.pointerDown(outside, { pointerType: "touch" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).not.toBe(trigger);
  });

  it("장면 이력이 비어 있으면 두 명령을 비활성화하고 콜백을 호출하지 않는다", () => {
    const props = createProps();
    const view = render(<StudioBg3dMobileViewportToolbar {...props} />);
    fireEvent.click(view.getByRole("button", { name: "뷰포트 추가 도구" }));
    const undo = view.getByRole("button", { name: "장면 실행 취소" });
    const redo = view.getByRole("button", { name: "장면 다시 실행" });
    expect(undo).toHaveProperty("disabled", true);
    expect(redo).toHaveProperty("disabled", true);
    fireEvent.click(undo); fireEvent.click(redo);
    expect(props.onUndo).not.toHaveBeenCalled();
    expect(props.onRedo).not.toHaveBeenCalled();
  });

  it("부모의 이력 변경을 반영하고 기존 명령을 한 번씩 전달한 뒤 초점을 돌려준다", () => {
    const props = createProps({ canUndo: true });
    const view = render(<StudioBg3dMobileViewportToolbar {...props} />);
    const trigger = view.getByRole("button", { name: "뷰포트 추가 도구" });
    fireEvent.click(trigger);
    expect(view.getByRole("button", { name: "장면 다시 실행" })).toHaveProperty("disabled", true);
    fireEvent.click(view.getByRole("button", { name: "장면 실행 취소" }));
    expect(props.onUndo).toHaveBeenCalledTimes(1);
    expect(props.onRedo).not.toHaveBeenCalled();
    expect(view.queryByTestId("bg3d-mobile-viewport-more-popover")).toBeNull();
    expect(document.activeElement).toBe(trigger);

    view.rerender(<StudioBg3dMobileViewportToolbar {...props} canUndo={false} canRedo />);
    fireEvent.click(trigger);
    expect(view.getByRole("button", { name: "장면 실행 취소" })).toHaveProperty("disabled", true);
    expect(view.getByRole("button", { name: "장면 다시 실행" })).toHaveProperty("disabled", false);
    fireEvent.click(view.getByRole("button", { name: "장면 다시 실행" }));
    expect(props.onUndo).toHaveBeenCalledTimes(1);
    expect(props.onRedo).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(trigger);
  });

  it("팝오버를 연 뒤 조작 차단 상태로 바뀌어도 실행 취소와 다시 실행을 차단한다", () => {
    const props = createProps({ canUndo: true, canRedo: true });
    const view = render(<StudioBg3dMobileViewportToolbar {...props} />);
    fireEvent.click(view.getByRole("button", { name: "뷰포트 추가 도구" }));
    view.rerender(<StudioBg3dMobileViewportToolbar {...props} controlsDisabled />);
    for (const name of ["뷰포트 추가 도구", "장면 실행 취소", "장면 다시 실행"]) {
      const control = view.getByRole("button", { name });
      expect(control).toHaveProperty("disabled", true);
      fireEvent.click(control);
    }
    expect(props.onUndo).not.toHaveBeenCalled();
    expect(props.onRedo).not.toHaveBeenCalled();
  });

  it("호스트가 명령을 거부해도 별도 이력이나 성공 상태를 만들지 않는다", () => {
    const rejectedUndo = vi.fn(() => false);
    const props = createProps({ canUndo: true, onUndo: rejectedUndo });
    const view = render(<StudioBg3dMobileViewportToolbar {...props} />);
    const trigger = view.getByRole("button", { name: "뷰포트 추가 도구" });
    fireEvent.click(trigger);
    fireEvent.click(view.getByRole("button", { name: "장면 실행 취소" }));
    expect(rejectedUndo).toHaveBeenCalledTimes(1);
    fireEvent.click(trigger);
    expect(view.getByRole("button", { name: "장면 실행 취소" })).toHaveProperty("disabled", false);
    expect(view.getByRole("button", { name: "장면 다시 실행" })).toHaveProperty("disabled", true);
    expect(view.queryByRole("status")).toBeNull();
  });

  it("Escape는 장면 이력을 건드리지 않고 팝오버만 닫는다", () => {
    const props = createProps({ canUndo: true, canRedo: true });
    const view = render(<StudioBg3dMobileViewportToolbar {...props} />);
    const trigger = view.getByRole("button", { name: "뷰포트 추가 도구" });
    fireEvent.click(trigger);
    fireEvent.keyDown(view.getByTestId("bg3d-mobile-viewport-more-popover"), { key: "Escape" });
    expect(view.queryByTestId("bg3d-mobile-viewport-more-popover")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(props.onUndo).not.toHaveBeenCalled();
    expect(props.onRedo).not.toHaveBeenCalled();
  });
});

it.each([
  { physicsInteractionLocked: true }, { placementActive: true }, { isCapturing: true },
  { isRestoringScene: true }, { isBatchRenderingShots: true }, { objectClipboard: { busy: true } },
])("배경 장면 작업 %j 중 이력 도구를 잠그고 종료 뒤 복구한다", lock => {
  const host = {
    canUndo: true, canRedo: true, doUndo: vi.fn(), doRedo: vi.fn(),
    physicsInteractionLocked: false, placementActive: false, isCapturing: false,
    isRestoringScene: false, isBatchRenderingShots: false,
  };
  const props = createProps();
  const view = render(<StudioBg3dMobileViewportToolbar {...props} {...createStudioBg3dMobileViewportControls(host)} />);
  fireEvent.click(view.getByRole("button", { name: "뷰포트 추가 도구" }));
  view.rerender(<StudioBg3dMobileViewportToolbar {...props} {...createStudioBg3dMobileViewportControls({ ...host, ...lock })} />);
  for (const name of ["장면 실행 취소", "장면 다시 실행"]) {
    const control = view.getByRole("button", { name });
    expect(control).toHaveProperty("disabled", true);
    fireEvent.click(control);
  }
  expect(host.doUndo).not.toHaveBeenCalled();
  expect(host.doRedo).not.toHaveBeenCalled();
  view.rerender(<StudioBg3dMobileViewportToolbar {...props} {...createStudioBg3dMobileViewportControls(host)} />);
  fireEvent.click(view.getByRole("button", { name: "장면 실행 취소" }));
  expect(host.doUndo).toHaveBeenCalledOnce();
});
