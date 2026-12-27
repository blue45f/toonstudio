// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  SettingsAiPrivacyDisclosure,
  SettingsQuickCards,
} from "./SettingsFirstScreenSections";

import { useI18n } from "@/shared/lib/i18n";
import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  setStudioUiExperienceLevel("simple");
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  setStudioUiExperienceLevel("simple");
});

describe("SettingsQuickCards 간편↔전문가 단일 스위치", () => {
  it("간편(기본)과 전문가 세그먼트 토글이 min-h-11 및 aria-pressed 계약을 지키고 저장된다", () => {
    const { container } = render(
      <MemoryRouter>
        <SettingsQuickCards />
        <SettingsAiPrivacyDisclosure />
      </MemoryRouter>,
    );

    const simpleBtn = screen.getByTestId("settings-ui-experience-simple");
    const expertBtn = screen.getByTestId("settings-ui-experience-expert");
    expect(simpleBtn.getAttribute("aria-pressed")).toBe("true");
    expect(expertBtn.getAttribute("aria-pressed")).toBe("false");
    expect(simpleBtn.className).toContain("min-h-11");
    expect(expertBtn.className).toContain("min-h-11");

    const quickNav = screen.getByTestId("settings-creator-quick-links");
    expect(within(quickNav).getAllByRole("link")).toHaveLength(3);

    const aiDisclosure = screen.getByTestId("settings-ai-privacy-disclosure");
    expect(aiDisclosure.textContent).toContain("OpenRouter");
    expect(aiDisclosure.textContent).toContain("ZDR");
    expect(aiDisclosure.textContent).toContain("allow_fallbacks: false");
    expect(aiDisclosure.textContent).toContain("₩0");

    fireEvent.click(expertBtn);
    expect(simpleBtn.getAttribute("aria-pressed")).toBe("false");
    expect(expertBtn.getAttribute("aria-pressed")).toBe("true");
    expect(window.localStorage.getItem("toonstudio-ui-experience-level")).toBe("expert");

    // 전문가 모드에서도 AI·베타 안전 고지는 그대로 보존되고 중첩 <details>는 0건이다.
    expect(screen.getByTestId("settings-ai-privacy-disclosure").textContent).toContain("data_collection: deny");
    expect(container.querySelectorAll("details details")).toHaveLength(0);
  });

  it("영어 로케일에서 표시 밀도 UI와 고지 문구에 한글이 섞이지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <MemoryRouter>
        <SettingsQuickCards />
        <SettingsAiPrivacyDisclosure />
      </MemoryRouter>,
    );

    expect(container.textContent ?? "").not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("settings-ui-experience-simple").textContent).toBe("Simple");
    expect(screen.getByTestId("settings-ui-experience-expert").textContent).toBe("Expert");
  });
});
