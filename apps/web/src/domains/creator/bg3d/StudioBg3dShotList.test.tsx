// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioBg3dShotList } from "./StudioBg3dShotList";
import { shotAspectDocument } from "./studio-bg3d-shot-framing.test-fixture";

afterEach(cleanup);
function props() {
  return { document: shotAspectDocument(), excludedIds: new Set(["shot-2"]), onSetExcludedIds: vi.fn(),
    onApply: vi.fn(), onMove: vi.fn(), onRemove: vi.fn(), onEditAspect: vi.fn(() => true), disabled: false };
}

describe("컷 출력 비율과 선택 목록", () => {
  it("설정값을 선택한 뒤 현재·선택·모든 컷을 구분하여 명령에 전달한다", () => {
    const input = props(); render(<StudioBg3dShotList {...input} />);
    fireEvent.change(screen.getByRole("combobox", { name: "적용할 비율" }), { target: { value: String(9 / 16) } });
    expect(input.onEditAspect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "현재 컷" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 컷 (2)" }));
    fireEvent.click(screen.getByRole("button", { name: "모든 컷" }));
    expect(input.onEditAspect.mock.calls).toEqual([["current", 9 / 16], ["selected", 9 / 16], ["all", 9 / 16]]);
    expect(screen.getByRole("status").textContent).toBe("컷 비율을 적용했어요.");
  });

  it("기존 컷 적용·순서·삭제 동작을 유지하며 저장된 컷 비율을 표시한다", () => {
    const input = props(); render(<StudioBg3dShotList {...input} />);
    fireEvent.click(screen.getByRole("button", { name: /2\. 컷 2 9:16/ }));
    fireEvent.click(screen.getByRole("button", { name: "컷 2 위로 이동" }));
    fireEvent.click(screen.getByRole("button", { name: "컷 2 삭제 · 실행 취소 가능" }));
    expect(input.onApply).toHaveBeenCalledWith("shot-1");
    expect(input.onMove).toHaveBeenCalledWith("shot-1", 0);
    expect(input.onRemove).toHaveBeenCalledWith("shot-1");
    expect(screen.getByRole("checkbox", { name: "컷 3 배치 렌더 선택" }).matches(":checked")).toBe(false);
    expect(screen.getByRole("button", { name: "모든 컷" }).className).toContain("min-h-11");
  });

  it("캡처 중 편집과 빈 선택 적용을 잠그고 외부 컷 적용 시 현재 비율을 반영한다", () => {
    const input = props(); const { rerender } = render(<StudioBg3dShotList {...input} disabled />);
    expect(screen.getByRole("combobox").matches(":disabled")).toBe(true); expect(screen.getByRole("button", { name: "현재 컷" }).matches(":disabled")).toBe(true);
    expect(screen.getByRole("checkbox", { name: "컷 1 배치 렌더 선택" }).matches(":disabled")).toBe(true);
    rerender(<StudioBg3dShotList {...input} excludedIds={new Set(["shot-0", "shot-1", "shot-2"])} />);
    expect(screen.getByRole("button", { name: "선택 컷 (0)" }).matches(":disabled")).toBe(true);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "1" } });
    rerender(<StudioBg3dShotList {...input} document={{ ...input.document, output: { ...input.document.output, exportAspectRatio: 4 / 3 } }} />);
    expect(screen.getByRole<HTMLSelectElement>("combobox").value).toBe(String(4 / 3));
  });
});
