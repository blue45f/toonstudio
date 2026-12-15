// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioCleanPenImageDialog } from "./StudioCleanPenImageDialog";
import { STUDIO_CLEAN_PEN_IMAGE_COPY } from "./studio-clean-pen-image-copy";
import type { StudioCleanPenImageEditState } from "./studio-clean-pen-image-session";
import { CLEAN_PEN_TEST_PNG, CLEAN_PEN_TEST_RESULT, CLEAN_PEN_TEST_STROKE } from "./studio-clean-pen-image-test-fixture";

vi.mock("../workspace/useStudioModalSheet", () => ({ useStudioModalSheet: vi.fn() }));
afterEach(cleanup);

function props() {
  const state: StudioCleanPenImageEditState = {
    phase: "ready", source: { src: CLEAN_PEN_TEST_PNG, width: 721, height: 83 },
    preview: CLEAN_PEN_TEST_RESULT, strokes: [CLEAN_PEN_TEST_STROKE], issue: null,
  };
  return { state, copy: STUDIO_CLEAN_PEN_IMAGE_COPY.en,
    onClose: vi.fn(), onStroke: vi.fn(), onUndoStroke: vi.fn(), onReset: vi.fn(), onRetry: vi.fn(),
    onApply: vi.fn((_reviewed: string | null) => true) };
}

describe("선 정리 미리보기의 실제 검토와 번역", () => {
  it("영문 제목·폭·보존 안내를 표시하고 로드한 native 결과만 적용 버튼에 전달한다", () => {
    const input = props(); render(<StudioCleanPenImageDialog {...input} />);
    expect(screen.getByRole("dialog", { name: /^Clean image lines$/ })).toBeTruthy();
    expect(screen.getByLabelText(/^Line width$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Erase width$/)).toBeTruthy();
    expect(screen.getByText(/One undo restores the previous document\./)).toBeTruthy();
    const apply = screen.getByRole("button", { name: /^Apply as a new layer$/ });
    expect(apply.hasAttribute("disabled")).toBe(true);
    const preview = document.querySelector("[data-studio-clean-pen-surface] img");
    if (!(preview instanceof HTMLImageElement)) throw new Error("Preview missing.");
    Object.defineProperties(preview, { naturalWidth: { value: 721 }, naturalHeight: { value: 83 } });
    fireEvent.load(preview);
    expect(apply.hasAttribute("disabled")).toBe(false);
    fireEvent.click(apply);
    expect(input.onApply).toHaveBeenCalledExactlyOnceWith(CLEAN_PEN_TEST_RESULT);
    fireEvent.click(screen.getByRole("button", { name: /^Close$/ }));
    expect(input.onClose).toHaveBeenCalledOnce();
  });
  it("미리보기 치수가 다르거나 stale이면 적용하지 않고 닫기 경로는 유지한다", () => {
    const input = props(); const view = render(<StudioCleanPenImageDialog {...input} />);
    const preview = document.querySelector("[data-studio-clean-pen-surface] img");
    if (!(preview instanceof HTMLImageElement)) throw new Error("Preview missing.");
    Object.defineProperties(preview, { naturalWidth: { value: 720 }, naturalHeight: { value: 83 } });
    fireEvent.load(preview);
    expect(screen.getByRole("button", { name: /^Apply as a new layer$/ }).hasAttribute("disabled")).toBe(true);
    view.rerender(<StudioCleanPenImageDialog {...input} state={{ ...input.state, phase: "stale", issue: "stale" }} />);
    expect(screen.getByText(/The document or selection changed\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Close$/ }).hasAttribute("disabled")).toBe(false);
    expect(input.onApply).not.toHaveBeenCalled();
  });
  it("대화상자의 실행 취소는 로컬 획에만 전달하고 문서 shortcut 경계를 유지한다", () => {
    const input = props(); render(<StudioCleanPenImageDialog {...input} />);
    const dialog = screen.getByRole("dialog", { name: /^Clean image lines$/ });
    expect(dialog.getAttribute("data-studio-shortcut-boundary")).toBe("true");
    fireEvent.keyDown(dialog, { key: "z", ctrlKey: true });
    expect(input.onUndoStroke).toHaveBeenCalledOnce(); expect(input.onApply).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/^Erase width$/), { target: { value: "2" } });
    expect(screen.getByRole("alert").textContent).toBe(input.copy.invalidWidth);
  });
});
