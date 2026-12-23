// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { EngineeringAdoptionGuideSection } from "./EngineeringAdoptionGuideSection";
import { EXTERNAL_WEBAPP_ADOPTION_GUIDES } from "./engineering-guides-data";

import { useI18n } from "@/shared/lib/i18n";

const WORKTREE_ROOT = resolve(import.meta.dirname, "../../../../../..");

describe("EngineeringAdoptionGuideSection", () => {
  afterEach(() => {
    act(() => useI18n.getState().setLang("ko"));
    cleanup();
  });

  it("renders all 6 external web app adoption guides and switches active playbooks", () => {
    render(<EngineeringAdoptionGuideSection locale="ko" />);

    expect(EXTERNAL_WEBAPP_ADOPTION_GUIDES).toHaveLength(6);
    expect(screen.getByTestId("adoption-panel-wasm64-dual-abi-bootstrap")).toBeTruthy();

    for (const guide of EXTERNAL_WEBAPP_ADOPTION_GUIDES) {
      const tab = screen.getByTestId(`adoption-tab-${guide.id}`);
      fireEvent.click(tab);
      expect(tab.getAttribute("aria-pressed")).toBe("true");
      expect(screen.getByTestId(`adoption-panel-${guide.id}`)).toBeTruthy();
    }
  });

  it("contains zero Hangul across all 6 playbooks in English mode and uses >= 44px touch targets", () => {
    act(() => useI18n.getState().setLang("en"));
    const { container } = render(<EngineeringAdoptionGuideSection locale="en" />);
    for (const guide of EXTERNAL_WEBAPP_ADOPTION_GUIDES) {
      fireEvent.click(screen.getByTestId(`adoption-tab-${guide.id}`));
      expect(container.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);
    }

    const tabs = within(screen.getByTestId(`adoption-tab-${EXTERNAL_WEBAPP_ADOPTION_GUIDES[0]!.id}`).closest('[role="group"]') as HTMLElement).getAllByRole("button");
    expect(tabs.length).toBe(6);
    for (const tab of tabs) {
      expect(tab.className).toContain("min-h-11");
    }
    expect(screen.getByTestId("adoption-copy-checklist-btn").className).toContain("min-h-11");
  });

  it("cites real existing repository files and keeps all new adoption modules <= 300 lines", () => {
    for (const guide of EXTERNAL_WEBAPP_ADOPTION_GUIDES) {
      expect(
        existsSync(resolve(WORKTREE_ROOT, guide.primaryRepoAnchor)),
        `missing primary anchor: ${guide.primaryRepoAnchor}`,
      ).toBe(true);
      for (const anchor of guide.repoAnchors) {
        expect(
          existsSync(resolve(WORKTREE_ROOT, anchor)),
          `missing guide repoAnchor: ${anchor}`,
        ).toBe(true);
      }
    }

    const newFiles = [
      "apps/web/src/domains/legal/technology/engineering-guides-snippets.ts",
      "apps/web/src/domains/legal/technology/engineering-guides-data.ts",
      "apps/web/src/domains/legal/technology/engineering-guides-runtime-data.ts",
      "apps/web/src/domains/legal/technology/EngineeringAdoptionGuideSection.tsx",
      "apps/web/src/domains/legal/technology/EngineeringGuidesPage.adoption.test.tsx",
    ];
    for (const relPath of newFiles) {
      const lines = readFileSync(resolve(WORKTREE_ROOT, relPath), "utf8").split("\n").length;
      expect(lines, `${relPath} line count (${lines}) must stay <= 300`).toBeLessThanOrEqual(300);
    }
  });
});
