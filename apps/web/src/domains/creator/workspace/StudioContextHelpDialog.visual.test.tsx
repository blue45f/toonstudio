// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioContextHelpDialog } from "./StudioContextHelpDialog";

afterEach(cleanup);

describe("StudioContextHelpDialog visual guidance", () => {
  it("shows a workspace overview and six visual help paths without changing dialog semantics", () => {
    render(
      <StudioContextHelpDialog
        open
        toolCommandId={null}
        onClose={vi.fn()}
        onOpenSection={vi.fn()}
      />,
    );

    expect(screen.getByRole("dialog", { name: "도움말 홈" })).toBeTruthy();
    const hero = document.querySelector('[data-studio-help-hero-visual="true"] img');
    expect(hero?.getAttribute("src")).toBe("/brand/production-os-workspace.svg");
    const visuals = [...document.querySelectorAll('[data-studio-help-visual="true"] img')];
    expect(visuals).toHaveLength(6);
    expect(visuals.map((image) => image.getAttribute("src"))).toEqual([
      "/brand/theme-scenes/ink-studio.svg",
      "/brand/theme-scenes/graphite-studio.svg",
      "/brand/theme-scenes/contrast-studio.svg",
      "/brand/theme-scenes/midnight-studio.svg",
      "/brand/theme-scenes/paper-studio.svg",
      "/brand/theme-scenes/aurora-studio.svg",
    ]);
    expect(visuals.every((image) => image.getAttribute("loading") === "lazy")).toBe(true);
  });

  it("길잡이가 없는 명령은 없는 글을 약속하지 않고 어디에 있는지 알려 준다", () => {
    render(<StudioContextHelpDialog open toolCommandId="file.save-draft" onClose={vi.fn()} onOpenSection={vi.fn()} />);
    const where = document.querySelector('[data-studio-command-where-help="true"]');
    expect(where?.textContent).toContain("메뉴 › 파일");
    const names = [...(where?.querySelectorAll("li") ?? [])].map((item) => item.textContent);
    expect(names).toContain("저장하기");
    expect(new Set(names).size).toBe(names.length);
    expect(document.body.textContent).not.toMatch(/준비 중|file\.save-draft/u);
  });
});
