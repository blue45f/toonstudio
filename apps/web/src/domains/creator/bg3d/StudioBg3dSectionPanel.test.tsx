// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n-core";
import { createStudioBg3dSectionPlane } from "../contracts/studio-bg3d-section-planes";
import { StudioBg3dSectionPanel } from "./StudioBg3dSectionPanel";
import type { StudioBg3dSectionPorts } from "./studio-bg3d-section-ports";
import { EMPTY_STUDIO_BG3D_SECTION_STATUS } from "./studio-bg3d-section-runtime";

const PLANE = createStudioBg3dSectionPlane("s", "벽", [0, 0, 0], [0, 0, 1]);
function ports(): StudioBg3dSectionPorts { return { planes: [PLANE], disabled: false, pickDisabled: false, pick: null, status: EMPTY_STUDIO_BG3D_SECTION_STATUS,
  add: vi.fn(() => null), addAxis: vi.fn(() => null), update: vi.fn(() => null), remove: vi.fn(() => null), faceCamera: vi.fn(() => null), beginPick: vi.fn(() => null), cancelPick: vi.fn() }; }
afterEach(() => { cleanup(); useI18n.getState().setLang("ko"); });
describe("연결된 단면 편집 패널", () => {
  it("실제 단면 조작·선택·회전 및 정면 카메라 명령을 호출한다", () => {
    const editor = { active: false, dragging: false, selectedId: null, mode: "translate" as const, setActive: vi.fn(() => null), select: vi.fn(() => null), setMode: vi.fn() };
    const p = { ...ports(), editor }, view = render(<StudioBg3dSectionPanel ports={p} />);
    fireEvent.click(screen.getByRole("button", { name: "단면 조작 (X)" })); expect(editor.setActive).toHaveBeenCalledWith(true);
    view.rerender(<StudioBg3dSectionPanel ports={{ ...p, editor: { ...editor, active: true, selectedId: "s" } }} />);
    fireEvent.click(screen.getByRole("button", { name: "회전 (R)" })); expect(editor.setMode).toHaveBeenCalledWith("rotate");
    const details = screen.getByLabelText("벽 · 이름").closest("details"); if (!details) throw Error("단면 항목 없음"); details.open = true;
    fireEvent.click(screen.getByRole("button", { name: "이 단면 조작" })); expect(editor.select).toHaveBeenCalledWith("s");
    fireEvent.click(screen.getByRole("button", { name: "정면으로 보기" })); expect(p.faceCamera).toHaveBeenCalledWith("s");
    view.rerender(<StudioBg3dSectionPanel ports={{ ...p, disabled: true, editor: { ...editor, active: true, dragging: true } }} />);
    expect(screen.getByRole("button", { name: "정면으로 보기" }).hasAttribute("disabled")).toBe(true);
  });
  it("축·면·세 점의 실제 포트를 호출하고 44px 조작 영역을 유지한다", () => {
    const p = ports(); render(<StudioBg3dSectionPanel ports={p} />);
    fireEvent.click(screen.getByRole("button", { name: "X 단면 추가" })); expect(p.addAxis).toHaveBeenCalledWith("x");
    fireEvent.click(screen.getByRole("button", { name: "면에서 만들기" })); expect(p.beginPick).toHaveBeenCalledWith("face");
    fireEvent.click(screen.getByRole("button", { name: "세 점으로 만들기" })); expect(p.beginPick).toHaveBeenCalledWith("three-points");
    for (const button of screen.getAllByRole("button")) expect(button.className).toContain("min-h-11");
    expect(screen.getByTestId("bg3d-section-panel").className).toContain("[word-break:keep-all]");
  });
  it("음수 위치·회전을 완성한 뒤 한 번 커밋하고 채움·표시·반전·삭제에 연결한다", () => {
    const p = ports(); render(<StudioBg3dSectionPanel ports={p} />);
    const x = screen.getByLabelText("벽 · X(m)"); fireEvent.change(x, { target: { value: "-" } }); fireEvent.change(x, { target: { value: "-2.5" } }); expect(p.update).not.toHaveBeenCalled();
    fireEvent.blur(x); expect(p.update).toHaveBeenLastCalledWith("s", { origin: [-2.5, 0, 0] }); expect(p.update).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByLabelText("벽 · 단면 채우기")); expect(p.update).toHaveBeenLastCalledWith("s", { fill: false });
    fireEvent.click(screen.getByLabelText("벽 · 편집 평면을 맨 앞에 표시")); expect(p.update).toHaveBeenLastCalledWith("s", { inFront: true });
    const details = screen.getByLabelText("벽 · 이름").closest("details"); if (!details) throw Error("단면 항목 없음"); details.open = true;
    fireEvent.click(screen.getByRole("button", { name: "남길 방향 반전" })); expect(p.update).toHaveBeenLastCalledWith("s", { normal: [-0, -0, -1] });
    fireEvent.click(screen.getByRole("button", { name: "단면 삭제" })); expect(p.remove).toHaveBeenCalledWith("s");
  });
  it("문서 변경 시 필드는 새 값으로 돌아오고 이름 변경에도 펼친 항목을 유지한다", () => {
    const p = ports(), view = render(<StudioBg3dSectionPanel ports={p} />);
    const details = screen.getByLabelText("벽 · 이름").closest("details"); if (!details) throw Error("단면 항목 없음"); details.open = true;
    fireEvent.change(screen.getByLabelText("벽 · X(m)"), { target: { value: "100" } });
    view.rerender(<StudioBg3dSectionPanel ports={{ ...p, planes: [{ ...PLANE, name: "창", origin: [4, 5, 6] }] }} />);
    expect((screen.getByLabelText("창 · X(m)") as HTMLInputElement).value).toBe("4"); expect((screen.getByLabelText("창 · 이름") as HTMLInputElement).value).toBe("창"); expect(details.open).toBe(true);
  });
  it("3개 활성 상한·캡처 잠금·오류를 UI에 반영하며 중간 선택을 취소한다", () => {
    const p = ports(), full = { ...p, planes: [PLANE, { ...PLANE, id: "b" }, { ...PLANE, id: "c" }] };
    const view = render(<StudioBg3dSectionPanel ports={full} />); expect(screen.getByRole("button", { name: "X 단면 추가" }).hasAttribute("disabled")).toBe(true);
    view.rerender(<StudioBg3dSectionPanel ports={{ ...p, pick: { mode: "three-points", count: 2 } }} />);
    fireEvent.click(screen.getByRole("button", { name: "선택 취소" })); expect(p.cancelPick).toHaveBeenCalledOnce();
    vi.mocked(p.update).mockReturnValue("캡처 중에는 편집할 수 없어요."); view.rerender(<StudioBg3dSectionPanel ports={p} />);
    fireEvent.click(screen.getByLabelText("벽 · 단면 채우기")); expect(screen.getByRole("alert").textContent).toContain("캡처");
    view.rerender(<StudioBg3dSectionPanel ports={{ ...p, disabled: true }} />); expect(screen.getByLabelText("벽 · X(m)").hasAttribute("disabled")).toBe(true);
  });
  it("번역 키 누락 시 기본 문구가 있고 언어를 바꾸면 실제 패널이 갱신된다", () => {
    render(<StudioBg3dSectionPanel ports={ports()} />); expect(screen.getByText("단면 컷")).toBeTruthy();
    act(() => useI18n.getState().setLang("en")); expect(screen.getByRole("button", { name: "Create from face" })).toBeTruthy();
    expect(screen.getByText("Section cuts")).toBeTruthy();
  });
});
