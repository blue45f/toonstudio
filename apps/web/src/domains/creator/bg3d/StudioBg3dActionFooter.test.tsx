// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dActionFooter } from "./StudioBg3dActionFooter";

afterEach(() => {
  cleanup();
});

function renderFooter(overrides: Partial<Parameters<typeof StudioBg3dActionFooter>[0]> = {}) {
  return render(
    <StudioBg3dActionFooter
      captureElementCount={3}
      deletingModelInProgress={false}
      error={null}
      hasCloneFailure={false}
      hasFilledOutput={true}
      hasPendingClone={false}
      hasPendingSharedCharacter={false}
      insertDisabled={false}
      isCapturing={false}
      isRestoringScene={false}
      materializationKind="editable-lt-bundle"
      mutationKind="connect"
      operation="insert"
      saveDisabled={false}
      saveNotice={null}
      sceneRecoveryError={null}
      sharedStageUpdateBlockedReason={null}
      toneOutputType="color"
      onClose={() => undefined}
      onEnableFilledOutput={() => undefined}
      onInsert={() => undefined}
      onOpenSharedStage={() => undefined}
      onSave={() => undefined}
      {...overrides}
    />,
  );
}

describe("StudioBg3dActionFooter mobile UX & WebGL recovery", () => {
  it("renders a calm Korean WebGL recovery banner while context is lost or restoring", () => {
    const { rerender } = renderFooter({ webglContextState: "lost" });
    const lostBanner = screen.getByRole("status");
    expect(lostBanner.getAttribute("data-studio-bg3d-webgl-recovery")).toBe("true");
    expect(lostBanner.textContent).toContain("백그라운드 전환으로 3D 화면이 잠시 중단됐어요");
    expect(lostBanner.className).toContain("break-keep");

    rerender(
      <StudioBg3dActionFooter
        captureElementCount={3}
        deletingModelInProgress={false}
        error={null}
        hasCloneFailure={false}
        hasFilledOutput={true}
        hasPendingClone={false}
        hasPendingSharedCharacter={false}
        insertDisabled={false}
        isCapturing={false}
        isRestoringScene={false}
        materializationKind="editable-lt-bundle"
        mutationKind="connect"
        operation="insert"
        saveDisabled={false}
        saveNotice={null}
        sceneRecoveryError={null}
        sharedStageUpdateBlockedReason={null}
        toneOutputType="color"
        webglContextState="restoring"
        onClose={() => undefined}
        onEnableFilledOutput={() => undefined}
        onInsert={() => undefined}
        onOpenSharedStage={() => undefined}
        onSave={() => undefined}
      />,
    );
    expect(screen.getByRole("status").textContent).toContain("3D 그래픽 컨텍스트를 복구하고 있어요");
  });

  it("preserves mobile safe-area footer padding, tabular-nums, and 44px touch targets", () => {
    const onInsert = vi.fn();
    const { container } = renderFooter({ onInsert });
    const footer = container.querySelector("footer");
    expect(footer?.className).toContain("env(safe-area-inset-bottom)");

    const insertButton = screen.getByRole("button", { name: /3명과 연결해 추가/u });
    expect(insertButton.className).toContain("tabular-nums");
    fireEvent.click(insertButton);
    expect(onInsert).toHaveBeenCalledTimes(1);
  });

  it.each([
    { hasFilledOutput: false, toneOutputType: "color", label: "선화만 추가" },
    { hasFilledOutput: true, toneOutputType: "color", label: "컬러 배경 추가" },
    { hasFilledOutput: true, toneOutputType: "monochrome", label: "음영 배경 추가" },
  ])("현재 출력 형식을 한 개의 동일한 버튼 이름으로 표시한다: $label", ({ hasFilledOutput, toneOutputType, label }) => {
    const onInsert = vi.fn();
    renderFooter({ hasFilledOutput, toneOutputType, mutationKind: "background-only", onInsert });
    const action = screen.getByRole("button", { name: label });
    expect(action.textContent).toBe(label);
    fireEvent.click(action);
    expect(onInsert).toHaveBeenCalledTimes(1);
  });

  it("소재를 보관할 때 원고 적용과 닫기 동작이 함께 실행되지 않는다", () => {
    const onClose = vi.fn(), onSave = vi.fn(), onInsert = vi.fn();
    renderFooter({ onClose, onSave, onInsert, operation: "update", mutationKind: "refresh" });
    const save = screen.getByRole("button", { name: "3D 소재를 라이브러리에 저장(원고 미반영)" });
    expect(save.getAttribute("title")).toContain("라이브러리");
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onInsert).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "3D 배경 업데이트" }));
    fireEvent.click(screen.getByRole("button", { name: "3D 배경 편집기 닫기" }));
    expect(onInsert).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("renders a quick 44px transparent background toggle above the insert footer when connected", () => {
    const onTransparentInsertChange = vi.fn();
    renderFooter({
      transparentInsert: false,
      onTransparentInsertChange,
    });
    const checkbox = screen.getByRole("checkbox", { name: /투명 배경으로 삽입/u }) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(checkbox.parentElement?.className).toContain("min-h-11");
    const root = checkbox.closest('[data-studio-bg3d-action-footer-root="true"]');
    expect(root?.className).toContain("shrink-0");
    expect(root?.className).toContain("bg-panel");

    fireEvent.click(screen.getByText("하늘·배경색 없이 오브젝트만 투명하게 올려요"));
    expect(onTransparentInsertChange).toHaveBeenCalledWith(true);
  });
});
