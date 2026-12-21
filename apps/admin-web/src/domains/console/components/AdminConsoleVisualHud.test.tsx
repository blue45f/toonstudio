// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "../../../shared/lib/i18n";

import { AdminConsoleVisualHud } from "./AdminConsoleVisualHud";

const initialI18n = useI18n.getState();

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState(initialI18n);
});

describe("AdminConsoleVisualHud", () => {
  it("비례 분포 SVG 바와 44px 상태 진단음 버튼을 렌더링한다", () => {
    render(
      <AdminConsoleVisualHud
        title="경로별 판정 분포"
        alertActive={true}
        segments={[
          { id: "pass", label: "통과", count: 8, tone: "good" },
          { id: "warn", label: "주의", count: 2, tone: "warn" },
          { id: "fail", label: "미달", count: 1, tone: "bad" },
        ]}
      />,
    );

    const hud = screen.getByTestId("admin-console-visual-hud");
    expect(hud.textContent).toContain("경로별 판정 분포");
    expect(hud.querySelectorAll("svg rect")).toHaveLength(3);

    const btn = screen.getByTestId("admin-console-diagnostic-ping");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
  });

  it("영어(en) 로케일에서 진단음 버튼이 영어로 표시된다", () => {
    useI18n.setState({ lang: "en" });
    render(
      <AdminConsoleVisualHud
        title="Member Status"
        segments={[
          { id: "active", label: "Active", count: 12, tone: "good" },
        ]}
      />,
    );

    const hud = screen.getByTestId("admin-console-visual-hud");
    expect(hud.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("admin-console-diagnostic-ping").textContent).toContain("Diagnostic tone");
  });
});
