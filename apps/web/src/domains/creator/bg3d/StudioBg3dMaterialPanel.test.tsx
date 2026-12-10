// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import { StudioBg3dMaterialPanel } from "./StudioBg3dMaterialPanel";
import type { StudioBg3dMaterialEditor } from "./useStudioBg3dMaterialEditor";
import { materialFixture } from "./studio-bg3d-material-editing.test-fixture";

const cleanups: (() => void)[] = [];
beforeEach(() => useI18n.getState().setLang("ko"));
afterEach(() => { cleanup(); for (const dispose of cleanups.splice(0)) dispose(); useI18n.getState().setLang("ko"); });
function fixture(overrides: Partial<StudioBg3dMaterialEditor> = {}) {
  const f = materialFixture(); cleanups.push(f.dispose);
  const apply = vi.fn<StudioBg3dMaterialEditor["apply"]>(async () => true);
  const select = vi.fn<StudioBg3dMaterialEditor["select"]>(), setMode = vi.fn<StudioBg3dMaterialEditor["setMode"]>();
  const extractSelected = vi.fn(), makeUnique = vi.fn(), paintSelection = vi.fn();
  const editor: StudioBg3dMaterialEditor = { revision: 1, rows: f.rows, selected: f.target, sharedSurfaceCount: 4, sharedObjectCount: 2,
    mode: "none", canPaint: true, disabled: false, busy: false, error: null, receipt: null,
    rendering: { status: "ready", editing: undefined, sources: f.sources, attachmentHashes: new Map(), images: new Map() },
    select, setMode, extractSelected, makeUnique, paintSelection, apply, pickSurface: () => false, ...overrides };
  const view = render(<StudioBg3dMaterialPanel editor={editor} />);
  return { f, editor, apply, select, setMode, extractSelected, makeUnique, paintSelection, ...view };
}
describe("실제 표면 재질 패널", () => {
  it("그룹 내 모델별 실제 슬롯을 표시하고 동일한 이름이어도 안정적인 선택 키로 전달한다", () => {
    const f = fixture(), select = screen.getByRole("combobox", { name: "선택 물체의 재질 표면" });
    expect(select.querySelectorAll("optgroup")).toHaveLength(3);
    expect(select.querySelectorAll("option")).toHaveLength(9);
    expect(screen.getByText("공유: 2개 물체 · 4개 표면")).toBeTruthy();
    const target = f.f.rows.find((row) => row.nodeId === "different-asset"); if (!target) throw new Error("대상 없음");
    fireEvent.change(select, { target: { value: target.key } });
    expect(f.select).toHaveBeenCalledWith(target.key);
  });
  it("숫자의 빈 값→0→0.5 입력은 초안으로 유지하고 적용할 때만 정확한 값으로 한 번 전달한다", () => {
    const f = fixture(), roughness = screen.getByRole("spinbutton", { name: "거칠기" });
    for (const value of ["", "0", "0.5"]) fireEvent.change(roughness, { target: { value } });
    expect(f.apply).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox", { name: "색상 방식" }), { target: { value: "replace" } });
    fireEvent.change(screen.getByLabelText("재질 색상"), { target: { value: "#123456" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "가로 이동" }), { target: { value: "-0.25" } });
    const form = roughness.closest("form"); if (!form) throw new Error("재질 form 없음");
    fireEvent.submit(form);
    expect(f.apply).toHaveBeenCalledOnce();
    expect(f.apply.mock.calls[0]?.[0]).toMatchObject({ id: f.f.target.definition.id,
      settings: { colorMode: "replace", color: "#123456", roughness: 0.5, opacityMultiplier: 1 }, uv: { offsetX: -0.25 } });
  });
  it("추출·칠하기·선택 표면 고유화는 별도 명령으로 연결되고 44px 터치 버튼을 제공한다", () => {
    const f = fixture();
    for (const label of ["재질 추출하기", "칠하기", "목록에서 추출", "선택 표면 고유화"]) {
      const button = screen.getByRole("button", { name: label }); expect(button.className).toContain("min-h-11"); fireEvent.click(button);
    }
    expect(f.setMode.mock.calls).toEqual([["extract"], ["paint"]]);
    expect(f.extractSelected).toHaveBeenCalledOnce(); expect(f.makeUnique).toHaveBeenCalledOnce();
    expect(f.apply).not.toHaveBeenCalled();
  });
  it("추출 재질의 전체 선택 적용을 실제 명령에 연결하고 미추출·잠금 상태에서는 호출하지 않는다", () => {
    const f = fixture(), label = "추출한 재질을 선택 모델 전체에 적용";
    const button = screen.getByRole("button", { name: label });
    expect(button.className).toContain("min-h-11"); fireEvent.click(button);
    expect(f.paintSelection).toHaveBeenCalledOnce();
    f.rerender(<StudioBg3dMaterialPanel editor={{ ...f.editor, canPaint: false }} />);
    fireEvent.click(screen.getByRole("button", { name: label })); expect(f.paintSelection).toHaveBeenCalledOnce();
    f.rerender(<StudioBg3dMaterialPanel editor={{ ...f.editor, disabled: true }} />);
    fireEvent.click(screen.getByRole("button", { name: label })); expect(f.paintSelection).toHaveBeenCalledOnce();
  });
  it("작업 중에는 값·명령이 모두 잠기며 추출하지 않은 재질의 칠하기도 비활성화한다", () => {
    const f = fixture({ disabled: true, busy: true, canPaint: false });
    for (const label of ["재질 추출하기", "칠하기", "목록에서 추출", "선택 표면 고유화", "공유 재질에 적용"]) {
      const button = screen.getByRole("button", { name: label }); expect(button.matches(":disabled")).toBe(true); fireEvent.click(button);
    }
    expect(screen.getByRole("spinbutton", { name: "거칠기" }).matches(":disabled")).toBe(true);
    expect(f.apply).not.toHaveBeenCalled(); expect(f.setMode).not.toHaveBeenCalled(); expect(f.makeUnique).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("재질 이미지");
  });
  it("지원하지 않는 셰이더를 표시만 하고 적용 버튼을 내지 않는다", () => {
    const f = fixture();
    f.rerender(<StudioBg3dMaterialPanel editor={{ ...f.editor, selected: { ...f.f.target, editable: false } }} />);
    expect(screen.getByText(/특수 셰이더/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "공유 재질에 적용" })).toBeNull();
    expect(screen.getByRole("button", { name: "선택 표면 고유화" }).matches(":disabled")).toBe(true);
  });
  it("적용 후 필드가 재설정되어도 완료 안내가 남고 영어 UI도 같은 작업을 제공한다", () => {
    const f = fixture();
    f.rerender(<StudioBg3dMaterialPanel editor={{ ...f.editor, revision: 2, receipt: "재질을 적용했어요. 실행 취소로 되돌릴 수 있어요." }} />);
    expect(screen.getByRole("status").textContent).toContain("실행 취소");
    act(() => useI18n.getState().setLang("en"));
    expect(screen.getByRole("region", { name: "Model materials" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Make surface unique" })).toBeTruthy();
  });
});
