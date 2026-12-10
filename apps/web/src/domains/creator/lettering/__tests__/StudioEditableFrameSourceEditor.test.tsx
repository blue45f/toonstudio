// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { StudioEditableFrameSource } from "@toonstudio/contracts/studio-authoring-geometry";
import { StudioEditableFrameSourceEditor } from "../StudioEditableFrameSourceEditor";
import { createStudioEditableFrameSource } from "../studio-editable-frame-builder";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
afterEach(cleanup);

function Controlled({ apply, disabled = false }: { apply: (source: StudioEditableFrameSource) => boolean; disabled?: boolean }) {
  const [source, setSource] = useState(createStudioEditableFrameSource(12));
  return <StudioEditableFrameSourceEditor source={source} onChange={setSource} onApply={apply} targetKey="panel:a" disabled={disabled} />;
}
describe("컷 원래 꼭짓점 재편집", () => {
  it("선택 꼭짓점의 좌표와 반경을 조절해 명시적인 적용에 전달한다", async () => {
    const apply = vi.fn<(source: StudioEditableFrameSource) => boolean>(() => true);
    render(<Controlled apply={apply} />);
    fireEvent.change(screen.getByLabelText("편집할 꼭짓점"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("꼭짓점 가로 좌표"), { target: { value: "640" } });
    fireEvent.change(screen.getByLabelText("꼭짓점 모서리 반경"), { target: { value: "32" } });
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "선택한 컷에 적용" }));
    await screen.findByText("선택한 컷의 꼭짓점과 모서리를 적용했어요.");
    expect(apply.mock.calls[0]?.[0].vertices[1]).toEqual({ x: 640, y: 40, cornerRadius: 32 });
    expect(apply.mock.calls[0]?.[0].vertices[0]).toEqual({ x: 20, y: 15, cornerRadius: 12 });
  });
  it("범위 초과와 자기 교차에는 적용을 막고 기존 원고는 변경하지 않는다", () => {
    const apply = vi.fn(() => true);
    render(<Controlled apply={apply} />);
    fireEvent.change(screen.getByLabelText("꼭짓점 가로 좌표"), { target: { value: "30001" } });
    expect(screen.getByRole("alert").textContent).toContain("-30000~30000");
    expect(screen.getByRole("button", { name: "선택한 컷에 적용" }).hasAttribute("disabled")).toBe(true);
    expect(apply).not.toHaveBeenCalled();
    cleanup();
    render(<StudioEditableFrameSourceEditor targetKey="crossed" onChange={vi.fn()} onApply={apply} source={{ version: 1, vertices: [
      { x: 0, y: 0, cornerRadius: 0 }, { x: 100, y: 100, cornerRadius: 0 },
      { x: 0, y: 100, cornerRadius: 0 }, { x: 100, y: 0, cornerRadius: 0 },
    ] }} />);
    expect(screen.getByRole("button", { name: "선택한 컷에 적용" }).hasAttribute("disabled")).toBe(true);
  });
  it("최소 꼭짓점 개수와 잠금, 실제 명령 거절을 유지한다", async () => {
    const apply = vi.fn(() => false);
    const { rerender } = render(<Controlled apply={apply} />);
    fireEvent.click(screen.getByRole("button", { name: "선택 꼭짓점 삭제" }));
    expect(screen.getByRole("button", { name: "선택 꼭짓점 삭제" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "선택한 컷에 적용" }));
    await screen.findByText("원고나 선택이 바뀌어 컷에 적용하지 못했어요.");
    rerender(<Controlled apply={apply} disabled />);
    expect(screen.getByLabelText("꼭짓점 가로 좌표").closest("fieldset")?.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "선택한 컷에 적용" }));
    expect(apply).toHaveBeenCalledTimes(1);
  });
});
