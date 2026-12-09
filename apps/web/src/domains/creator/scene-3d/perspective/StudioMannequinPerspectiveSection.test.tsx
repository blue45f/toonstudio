// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioMannequinPerspectiveSection } from "./StudioMannequinPerspectiveSection";
import type { StudioMannequinPerspectiveSettings } from "./studio-mannequin-perspective-settings";

const locale = vi.hoisted(() => ({ lang: "ko" }));
vi.mock("@/shared/lib/i18n", () => ({ useI18n: (selector: (state: { lang: string }) => string) => selector(locale) }));
afterEach(() => { cleanup(); locale.lang = "ko"; });
function Fixture({ disabled = false }: { disabled?: boolean }) {
  const [value, setValue] = useState<StudioMannequinPerspectiveSettings>({ profile: "simple", strength: 0 });
  return <StudioMannequinPerspectiveSection value={value} onChange={setValue} disabled={disabled} />;
}
describe("원근 과장 실제 컨트롤", () => {
  it("프로필·강도를 전달하고 0%로 복귀한다", () => {
    render(<Fixture />);
    fireEvent.change(screen.getByRole("combobox", { name: "원근 과장 방식" }), { target: { value: "comic" } });
    const slider = screen.getByRole("slider", { name: /원근 과장 강도/u });
    fireEvent.change(slider, { target: { value: "170" } });
    expect(slider.getAttribute("aria-valuetext")).toBe("170%");
    expect(slider.closest("fieldset")?.getAttribute("data-profile")).toBe("comic");
    fireEvent.click(screen.getByRole("button", { name: "과장 끄기" }));
    expect(slider.getAttribute("aria-valuetext")).toBe("0%");
  });
  it("영문 이름과 disabled 경계를 제공한다", () => {
    locale.lang = "en"; render(<Fixture disabled />);
    const slider = screen.getByRole("slider", { name: /Exaggeration strength/u });
    expect(slider.closest("fieldset")?.disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Turn exaggeration off" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Exaggeration profile" })).toBeTruthy();
  });
});
