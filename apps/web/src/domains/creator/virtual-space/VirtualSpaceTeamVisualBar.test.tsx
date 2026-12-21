// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { VirtualSpaceTeamVisualBar } from "./VirtualSpaceTeamVisualBar";

import { useI18n } from "@/shared/lib/i18n";

afterEach(() => {
  act(() => {
    useI18n.setState({ lang: "ko" });
  });
  cleanup();
});

describe("VirtualSpaceTeamVisualBar", () => {
  it("renders roster capacity SVG bar, project link badge, 44px lobby brief button, and clean English output", () => {
    const { container } = render(
      <VirtualSpaceTeamVisualBar
        workspaceName="Atelier Alpha"
        memberCount={5}
        projectCount={2}
        inviteCount={1}
        attached
      />,
    );

    const bar = screen.getByTestId("virtual-space-team-visual-bar");
    expect(container.querySelector("svg[viewBox='0 0 300 10']")).not.toBeNull();
    expect(bar.textContent).toContain("현재 작품 연결됨");

    const btn = screen.getByTestId("virtual-space-team-audio-btn");
    expect(btn.className).toContain("min-h-11");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(bar.textContent).toContain("Work linked");
    expect(bar.textContent).not.toMatch(/[가-힣]/u);
  });
});
