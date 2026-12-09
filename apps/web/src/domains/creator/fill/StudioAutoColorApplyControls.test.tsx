// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import { planStudioAutoColorResultBundle } from "../export/studio-auto-color-result-plan";
import { studioImageLayerExportIssue } from "../export/studio-image-layer-export-contract";
import { StudioAutoColorApplyControls } from "./StudioAutoColorApplyControls";
import { studioAutoColorLayerPairUnsupportedReason } from "./studio-auto-color-layer-pair-commit";
import { createAutoColorPairFixture } from "./studio-auto-color-layer-pair-test-fixture";

beforeEach(() => useI18n.getState().setLang("ko"));
afterEach(() => { cleanup(); useI18n.getState().setLang("ko"); });

describe("자동채색 두 레이어 적용 문구", () => {
  it("영문 화면은 기능 ID를 유지한 채 라디오·설명·상태·적용을 번역한다", () => {
    useI18n.getState().setLang("en");
    const onChange = vi.fn(), onApply = vi.fn();
    const props = {
      mode: "line-base-layers" as const, onChange, onApply,
      available: { selected: true, "new-paint-layer": true, "line-base-layers": true },
      canApply: true, busy: false, applying: false,
    };
    const view = render(<StudioAutoColorApplyControls {...props} />);
    expect(screen.getByRole("radiogroup", { name: "Automatic color apply target" })).toBeTruthy();
    const target = screen.getByRole("radio", { name: /^Transparent line art and base color/u });
    expect(target.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(target);
    expect(onChange).toHaveBeenCalledExactlyOnceWith("line-base-layers");
    fireEvent.click(screen.getByRole("button", { name: "Apply as transparent line art and base color", exact: true }));
    expect(onApply).toHaveBeenCalledOnce();
    expect(view.container.textContent).not.toMatch(/[가-힣]/u);
    const source = createAutoColorPairFixture()[0]!;
    view.rerender(<StudioAutoColorApplyControls {...props} applying layerPairUnavailableReason={studioAutoColorLayerPairUnsupportedReason({ ...source, opacity: 0.5 }, false)} />);
    expect(screen.getByRole("status").textContent).toContain("100% source opacity");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Applying…" }).disabled).toBe(true);
    act(() => useI18n.getState().setLang("ko"));
    expect(screen.getByRole("radiogroup", { name: "자동 채색 적용 대상" })).toBeTruthy();
  });
  it("영문 레이어 이름과 출력 실패 사유도 관계 ID와 분리된다", () => {
    useI18n.getState().setLang("en");
    const family = createAutoColorPairFixture();
    expect(family[1]!.name).toContain("Base color");
    expect(family[2]!.name).toContain("Transparent line art");
    expect(family[1]!.autoColorLayerPair?.role).toBe("color");
    expect(planStudioAutoColorResultBundle(family, family[1]!.id).slots.map(slot => slot.role)).toEqual(["source", "color", "lineart"]);
    expect(() => planStudioAutoColorResultBundle(family, family[0]!.id)).toThrow("Select a base-color");
    expect(() => planStudioAutoColorResultBundle(family.slice(0, 2), family[1]!.id)).toThrow("links do not match");
    expect(studioImageLayerExportIssue(new Error("read failed"))).toContain("could not be read or exported as PNG");
  });
});
