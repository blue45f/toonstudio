// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioBg3dOutputScopePanel } from "./StudioBg3dOutputScopePanel";
import type { StudioBg3dOutputScopePorts } from "./useStudioBg3dOutputScope";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
afterEach(cleanup);
function ports(patch: Partial<StudioBg3dOutputScopePorts> = {}): StudioBg3dOutputScopePorts {
  return { settings: null, selectedCount: 1, missingCount: 0, disabled: false, error: null, change: vi.fn(), ...patch };
}
describe("이미지·LT 출력 객체 패널", () => {
  it("선택만/선택 제외를 typed command로 보내며 기록된 범위는 명시적 갱신으로 바꾼다", () => {
    const input = ports({ settings: { mode: "selected", nodeIds: ["box"] } }); render(<StudioBg3dOutputScopePanel ports={input} />);
    fireEvent.click(screen.getByText("이미지·LT 출력 객체"));
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "선택만" }).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "선택 제외" })); expect(input.change).toHaveBeenLastCalledWith("excluded");
    fireEvent.click(screen.getByRole("button", { name: "현재 선택으로 갱신" })); expect(input.change).toHaveBeenLastCalledWith("selected");
    fireEvent.click(screen.getByRole("radio", { name: "전체" })); expect(input.change).toHaveBeenLastCalledWith("all");
  });
  it("빈 선택은 전체로 돌아갈 수 있으며 사라진 ID와 실패 사유를 읽을 수 있다", () => {
    const input = ports({ selectedCount: 0, missingCount: 1, settings: { mode: "excluded", nodeIds: ["gone"] }, error: "장면이 변경됐어요." });
    render(<StudioBg3dOutputScopePanel ports={input} />); fireEvent.click(screen.getByText("이미지·LT 출력 객체"));
    for (const name of ["선택만", "선택 제외"]) expect(screen.getByRole<HTMLInputElement>("radio", { name }).disabled).toBe(true);
    expect(screen.getAllByRole("alert").map((node) => node.textContent).join(" ")).toContain("기록한 객체 일부가 없어졌어요");
    fireEvent.click(screen.getByRole("radio", { name: "전체" })); expect(input.change).toHaveBeenLastCalledWith("all");
  });
});
