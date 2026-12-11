// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_STUDIO_BG3D_RENDER_EFFECTS as DEFAULT, type StudioBg3dRenderEffects } from "../contracts/studio-bg3d-render-effects";
import { StudioBg3dRenderEffectsPanel } from "./StudioBg3dRenderEffectsPanel";

function Harness({ disabled = false, commit = () => {} }: { readonly disabled?: boolean; readonly commit?: (settings: StudioBg3dRenderEffects | null) => void }) {
  const [settings, setSettings] = useState<StudioBg3dRenderEffects | null>(null);
  return <><StudioBg3dRenderEffectsPanel ports={{ settings, disabled, onChange(value) { commit(value); setSettings(value); return null; } }} />
    <output data-testid="effects-json">{JSON.stringify(settings)}</output></>;
}
afterEach(cleanup);
describe("실제 화면 효과 편집 패널", () => {
  it("켜기와 확정된 숫자만 포트에 전달하고 전체 끄기를 null로 저장한다", () => {
    const commit = vi.fn(); render(<Harness commit={commit} />);
    fireEvent.click(screen.getByText("심도·블룸·색 보정")); fireEvent.click(screen.getByLabelText("아웃포커싱 켜기")); expect(commit).toHaveBeenCalledOnce();
    const focus = screen.getByLabelText("초점 거리(m)");
    fireEvent.change(focus, { target: { value: "12.5" } }); expect(commit).toHaveBeenCalledOnce();
    fireEvent.blur(focus); expect(commit).toHaveBeenCalledTimes(2); expect(screen.getByTestId("effects-json").textContent).toContain('"focusDistance":12.5');
    fireEvent.click(screen.getByLabelText("블룸 켜기")); fireEvent.click(screen.getByLabelText("색 보정 켜기"));
    fireEvent.click(screen.getByRole("button", { name: "화면 효과 모두 끄기" })); expect(commit).toHaveBeenLastCalledWith(null);
    expect(screen.getByTestId("effects-json").textContent).toBe("null");
  });
  it("발광 재질만 번짐은 블룸을 켠 뒤에만 편집하며 밝기 기준과 다른 효과를 보존한다", () => {
    const commit = vi.fn(); const view = render(<Harness commit={commit} />);
    fireEvent.click(screen.getByText("심도·블룸·색 보정"));
    const selective = screen.getByLabelText("발광 재질만 번짐");
    expect(selective.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByLabelText("블룸 켜기"));
    fireEvent.click(selective);
    expect(commit).toHaveBeenLastCalledWith({ ...DEFAULT, bloom: { ...DEFAULT.bloom, enabled: true, emissiveOnly: true } });
    const threshold = screen.getByLabelText("빛 번짐 기준");
    fireEvent.change(threshold, { target: { value: "0.05" } }); fireEvent.blur(threshold);
    expect(commit).toHaveBeenLastCalledWith({ ...DEFAULT, bloom: { ...DEFAULT.bloom, enabled: true, emissiveOnly: true, threshold: 0.05 } });
    view.rerender(<Harness disabled commit={commit} />);
    expect(selective.hasAttribute("disabled")).toBe(true);
    fireEvent.click(selective);
    expect(commit).toHaveBeenCalledTimes(3);
  });
  it("빈 값·범위 밖 숫자는 기존 값으로 돌아가며 캡처 잠금 중에는 저장하지 않는다", () => {
    const commit = vi.fn(); const view = render(<Harness commit={commit} />);
    fireEvent.click(screen.getByText("심도·블룸·색 보정")); fireEvent.click(screen.getByLabelText("아웃포커싱 켜기"));
    const focus = screen.getByLabelText("초점 거리(m)");
    for (const value of ["", "0", "1001"]) { fireEvent.change(focus, { target: { value } }); fireEvent.blur(focus); expect(focus instanceof HTMLInputElement && focus.value).toBe("5"); }
    expect(commit).toHaveBeenCalledOnce(); view.rerender(<Harness disabled commit={commit} />);
    expect(screen.getByLabelText("초점 거리(m)").hasAttribute("disabled")).toBe(true); fireEvent.click(screen.getByLabelText("블룸 켜기")); expect(commit).toHaveBeenCalledOnce();
  });
  it("포트가 없으면 준비 상태로 비활성화하고 실제 편집 거부를 표시한다", () => {
    const view = render(<StudioBg3dRenderEffectsPanel />); fireEvent.click(screen.getByText("심도·블룸·색 보정"));
    expect(screen.getByRole("status").textContent).toContain("준비"); expect(screen.getByLabelText("블룸 켜기").hasAttribute("disabled")).toBe(true);
    const commit = vi.fn(() => "현재 장면을 복원 중이에요."); view.rerender(<StudioBg3dRenderEffectsPanel ports={{ settings: DEFAULT, disabled: false, onChange: commit }} />);
    fireEvent.click(screen.getByLabelText("블룸 켜기")); expect(screen.getByRole("alert").textContent).toContain("복원"); expect(commit).toHaveBeenCalledOnce();
  });
});
