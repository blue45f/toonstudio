// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import { StudioBg3dPersonalMaterialsPanel } from "./StudioBg3dPersonalMaterialsPanel";
import { materialFixture } from "./studio-bg3d-material-editing.test-fixture";
import { readStudioBg3dEffectiveModelSourceRestriction } from "./studio-bg3d-model-source-restriction";
import type { StudioBg3dPersonalMaterials } from "./useStudioBg3dPersonalMaterials";

const disposals: (() => void)[] = [];
beforeEach(() => useI18n.getState().setLang("ko"));
afterEach(() => { cleanup(); for (const dispose of disposals.splice(0)) dispose(); useI18n.getState().setLang("ko"); });
function fixture(overrides: Partial<StudioBg3dPersonalMaterials> = {}) {
  const f = materialFixture(); disposals.push(f.dispose);
  const save = vi.fn<StudioBg3dPersonalMaterials["save"]>(async () => true), apply = vi.fn<StudioBg3dPersonalMaterials["apply"]>(async () => true);
  const rename = vi.fn<StudioBg3dPersonalMaterials["rename"]>(async () => true), remove = vi.fn<StudioBg3dPersonalMaterials["remove"]>(async () => true);
  const refresh = vi.fn<StudioBg3dPersonalMaterials["refresh"]>(async () => true), cancel = vi.fn();
  const library: StudioBg3dPersonalMaterials = { scopeKey: "account-session", loaded: false, busy: false, canSave: true, canApply: true,
    error: null, notice: null, save, apply, rename, remove, refresh, cancel, isBusy: () => false,
    entries: [{ id: "material-one", owner: "user:one", name: "붉은 벽돌", createdAt: 1, updatedAt: 1,
      source: { modelId: "stored-a", attachment: f.attachmentA, restriction: readStudioBg3dEffectiveModelSourceRestriction({}) }, definition: f.target.definition }], ...overrides };
  const view = render(<StudioBg3dPersonalMaterialsPanel library={library} />);
  fireEvent.click(screen.getByRole("button", { name: "개인 재질 보관함" }));
  return { library, save, apply, rename, remove, refresh, cancel, ...view };
}

describe("개인 재질함의 실제 패널 연결", () => {
  it("열기·현재 표면 저장·선택 전체 적용·이름 변경·재질함 제거를 각각 연결한다", async () => {
    const f = fixture(); expect(f.refresh).toHaveBeenCalledOnce();
    expect(screen.getByText(/원본 모델과 이용 권리를 함께 보존/)).toBeTruthy();
    const save = screen.getByRole("button", { name: "현재 표면 재질 저장" }); expect(save.matches(":disabled")).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: "새 개인 재질 이름" }), { target: { value: "푸른 금속" } });
    await act(async () => fireEvent.click(save)); expect(f.save).toHaveBeenCalledWith("푸른 금속");
    expect(screen.getByRole("textbox", { name: "새 개인 재질 이름" }).getAttribute("value")).toBe("");
    const item = screen.getByRole("listitem");
    fireEvent.click(within(item).getByRole("button", { name: "선택 모델 전체에 적용" })); expect(f.apply).toHaveBeenCalledWith("material-one");
    fireEvent.change(within(item).getByRole("textbox", { name: "저장 재질 이름" }), { target: { value: "붉은 벽돌 수정" } });
    fireEvent.click(within(item).getByRole("button", { name: "이름 저장" })); expect(f.rename).toHaveBeenCalledWith("material-one", "붉은 벽돌 수정");
    fireEvent.click(within(item).getByRole("button", { name: "재질함에서 제거" })); expect(f.remove).toHaveBeenCalledWith("material-one");
    for (const button of screen.getAllByRole("button")) expect(button.className).toContain("min-h-11");
  });
  it("준비 중에는 원본·값·쓰기 명령을 잠그고 취소만 허용한다", () => {
    const f = fixture({ loaded: true, busy: true, canSave: false, canApply: false });
    for (const label of ["현재 표면 재질 저장", "선택 모델 전체에 적용", "이름 저장", "재질함에서 제거", "재질함 새로고침"]) {
      const button = screen.getByRole("button", { name: label }); expect(button.matches(":disabled")).toBe(true); fireEvent.click(button);
    }
    expect(f.save).not.toHaveBeenCalled(); expect(f.apply).not.toHaveBeenCalled(); expect(f.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "재질함 작업 취소" })); expect(f.cancel).toHaveBeenCalledOnce();
    expect(screen.getAllByRole("textbox").every(input => input.matches(":disabled"))).toBe(true);
  });
  it("오류와 다시 시도를 표시하고, 새로고침한 이름·빈 목록·영어 UI를 반영한다", () => {
    const f = fixture({ loaded: true, error: "원본이 삭제돼 저장하지 않았어요." });
    expect(screen.getByRole("alert").textContent).toContain("원본이 삭제");
    fireEvent.click(screen.getByRole("button", { name: "재질함 새로고침" })); expect(f.refresh).toHaveBeenCalledOnce();
    const first = f.library.entries[0]; if (!first) throw new Error("재질 fixture 필요");
    f.rerender(<StudioBg3dPersonalMaterialsPanel library={{ ...f.library, error: null, entries: [{ ...first, name: "동기화된 이름", updatedAt: 2 }] }} />);
    expect(screen.getByRole("textbox", { name: "저장 재질 이름" }).getAttribute("value")).toBe("동기화된 이름");
    f.rerender(<StudioBg3dPersonalMaterialsPanel library={{ ...f.library, error: null, entries: [] }} />);
    expect(screen.getByText(/아직 저장한 재질이 없어요/)).toBeTruthy();
    act(() => useI18n.getState().setLang("en"));
    expect(screen.getByRole("region", { name: "Personal material library" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save current surface material" })).toBeTruthy();
  });
});
