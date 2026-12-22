// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { SpaceShortcutsHelp } from "./SpaceShortcutsHelp";

afterEach(() => {
  cleanup();
  act(() => useI18n.setState({ lang: "ko" }));
});

describe("가상 공간의 조작 도움말", () => {
  it("꾸미기와 설정 패널이 모두 공간의 실제 조작 키 도움말을 연다", () => {
    const panel = readFileSync(resolve(process.cwd(), "apps/web/src/domains/creator/virtual-space/hud/VirtualSpaceSidePanelContent.tsx"), "utf8");
    const between = (from: string, to: string) => panel.slice(panel.indexOf(from), panel.indexOf(to, panel.indexOf(from)));
    expect(between('case "build":', 'case "settings":')).toContain("onClick={() => setHelpOpen(true)}");
    expect(between('case "settings":', 'case "board":')).toContain("onClick={() => setHelpOpen(true)}");
  });

  it.each([
    ["ko", "걷기 (방향키도 가능)", "가까운 대상과 상호작용"],
    ["en", "Walk (arrow keys too)", "Interact with what is nearby"],
  ] as const)("%s 화면에서 걷기와 상호작용을 화면 언어로 알려 준다", (lang, walk, interact) => {
    act(() => useI18n.setState({ lang }));
    render(<SpaceShortcutsHelp open sheet={false} onClose={vi.fn()} onReplayTour={vi.fn()} />);
    expect(screen.getByText(walk)).toBeTruthy();
    expect(screen.getByText(interact)).toBeTruthy();
  });
});
