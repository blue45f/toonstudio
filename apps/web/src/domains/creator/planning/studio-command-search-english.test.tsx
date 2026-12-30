// @vitest-environment jsdom

/** 영어 화면에서 «기능·설정 찾기»가 한국어를 섞어 보여 주지 않는지 지킨다. */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Command } from "cmdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommandPaletteUnavailableStudioSection } from "@/shared/components/command-palette-unavailable-section";
import { useI18n } from "@/shared/lib/i18n";

import {
  installStudioCommandExecutionBindings,
  resetStudioCommandExecutionBindingsForTests,
  type StudioCommandExecutionBinding,
} from "../hardware/command-execution-registry";
import { STUDIO_COMMAND_SEARCH_SCOPE_LABELS } from "../hardware/command-search-scope";
import { STUDIO_COMMAND_CATALOG } from "../studio-command-catalog";
import { STUDIO_SEARCH_SECTION_LABELS, searchStudio } from "../studio-command-search";
import { STUDIO_MAIN_MENU_GROUP_TITLES } from "../studio-main-menu-group-titles";
import { projectStudioMainMenuToSevenStandardGroups } from "../studio-shell/studio-standard-seven-menu-projection";
import { StudioCommandSearchDialog } from "../StudioCommandSearchDialog";
import { studioTutorialSourceCopy } from "../workspace/feature-tutorial-en-fallbacks";
import { STUDIO_FEATURE_TUTORIALS } from "../workspace/feature-tutorials";

import { StudioAllToolsCrossSurfaceGuidance } from "./StudioAllToolsUnavailableGuidance";
import { studioSearchEnglish } from "./studio-command-search-copy";
import {
  resolveStudioSearchEntryUnavailability,
  searchUnavailableStudioFeaturesForDocument,
  studioDiscoverableSearchIndex,
} from "./studio-command-search-unavailability";

import type { StudioInspectorActionContext } from "../inspector/studio-inspector-actions";

const HANGUL = /[가-힣]/u;
const { entries } = studioDiscoverableSearchIndex();
const pack = JSON.parse(
  readFileSync(resolve(process.cwd(), "apps/web/public/i18n/studio/en.json"), "utf8"),
) as Readonly<Record<string, string>>;

describe("영어 짝", () => {
  it("모든 결과에 영어 이름이 있다", () => {
    expect(entries.filter(({ labelEn }) => !labelEn || HANGUL.test(labelEn)).map(({ id }) => id)).toEqual([]);
  });

  it("모든 위치·범위·구획 이름에 영어 짝이 있다", () => {
    const names = [
      ...entries.map(({ location }) => location),
      ...Object.values(STUDIO_COMMAND_SEARCH_SCOPE_LABELS),
      ...Object.values(STUDIO_SEARCH_SECTION_LABELS),
    ];
    expect([...new Set(names)].filter((name) => HANGUL.test(studioSearchEnglish(name)))).toEqual([]);
  });

  it("메뉴 위치의 영어 이름은 영어 메뉴와 같다", () => {
    const groups = STUDIO_MAIN_MENU_GROUP_TITLES.map(({ id, labelEn, labelKey }) => ({
      id,
      // 도움말 묶음 이름은 `studio-main-menu-groups.ts`가 언어 파일 없이 직접 정한다.
      label: id === "help" ? "Help" : labelEn ?? pack[labelKey ?? `studio.mainMenu.group.${id}.label`] ?? `${id}?`,
      items: STUDIO_COMMAND_CATALOG.filter(({ origins }) =>
        origins.find(({ source }) => source === "menu")?.nativeId.startsWith(`${id}/`))
        .map((command): { id: string; sectionLabel?: string } => ({ id: command.id })),
    }));
    const wrong: string[] = [];
    for (const menu of projectStudioMainMenuToSevenStandardGroups(groups, { lang: "en" })) {
      let section: string | undefined;
      for (const item of menu.items) {
        section = item.sectionLabel ?? section;
        const expected = ["Menu", menu.label, ...(section && section !== menu.label ? [section] : [])].join(" › ");
        const actual = studioSearchEnglish(entries.find(({ id }) => id === item.id)?.location ?? "");
        if (actual !== expected) wrong.push(`${item.id}: ${actual} ≠ ${expected}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("튜토리얼 이름은 튜토리얼 화면의 영어 제목과 같다", () => {
    for (const tutorial of STUDIO_FEATURE_TUTORIALS) {
      const title = pack[`studio.tutorial.${tutorial.id}.title`] ?? studioTutorialSourceCopy(tutorial, false).title;
      expect(entries.find(({ id }) => id === `tutorial.${tutorial.id}`)?.labelEn, tutorial.id).toBe(title);
    }
  });

  it("열 수 없는 이유·필요 모드·대안에 모두 영어 짝이 있다", () => {
    const contexts: readonly (StudioInspectorActionContext | undefined)[] = [
      undefined,
      { hasSelection: false, selectedType: null, drawing: false },
      { hasSelection: false, selectedType: null, drawing: true, drawingToolPropertiesAvailable: false },
      { hasSelection: true, selectedType: "shape", drawing: false },
      { hasSelection: true, selectedType: "text", drawing: false },
    ];
    const allOn = { inspector: true, palette: true, tutorial: true, help: true };
    const allOff = { inspector: false, palette: false, tutorial: false, help: false };
    const binding = (commandId: string, disabled: boolean): readonly [string, StudioCommandExecutionBinding] =>
      [commandId, { commandId, label: commandId, disabled, execute: vi.fn() }];
    const tools = ["tool.lettering", "tool.pen", "tool.select"].map((commandId) => binding(commandId, false));
    const seen = new Set<string>();
    for (const entry of entries) {
      const blocked = entry.target.type === "command" ? [binding(entry.target.commandId, true)] : [];
      for (const context of contexts) for (const available of [allOn, allOff]) for (const bindings of [[], tools, [...tools, ...blocked]]) {
        const guidance = resolveStudioSearchEntryUnavailability(
          entry, available, context, new Map(bindings), { allowNavigationHrefFallback: true },
        );
        if (!guidance) continue;
        for (const text of [guidance.badge, guidance.footerHint, guidance.reason, guidance.requiredMode, ...guidance.alternatives.map(({ label }) => label)]) seen.add(text);
      }
    }
    expect(seen.size).toBeGreaterThan(50);
    expect([...seen].filter((text) => HANGUL.test(studioSearchEnglish(text)))).toEqual([]);
  });

  it("사이트 명령 검색에 넘기는 안내에도 영어 짝을 함께 넘긴다", () => {
    const paths = ["/", "/studio/canvas", "/studio/p/project-1/story", "/studio/p/project-1/overview"];
    for (const path of paths) for (const query of ["글꼴", "브러시", "3D 캐릭터 작업실", "화면에 맞게"]) {
      const matches = searchUnavailableStudioFeaturesForDocument(query, path);
      expect(matches.length, query).toBeGreaterThan(0);
      for (const { english } of matches) {
        expect(english).toBeDefined();
        expect(Object.values(english ?? {}).filter((text) => HANGUL.test(text))).toEqual([]);
      }
    }
  });
});

describe("영어 화면의 «기능·설정 찾기» 창", () => {
  const previous = useI18n.getState().lang;
  beforeEach(() => act(() => useI18n.setState({ lang: "en" })));
  afterEach(() => {
    cleanup();
    resetStudioCommandExecutionBindingsForTests();
    vi.unstubAllGlobals();
    act(() => useI18n.setState({ lang: previous }));
  });

  const handlers = { onNavigateInspector: vi.fn(), onExpandPalette: vi.fn(), onOpenTutorial: vi.fn(), onOpenHelp: vi.fn() };
  const hangulLeft = (): string[] => {
    const dialog = screen.getByRole("dialog");
    const attributes = [...dialog.querySelectorAll("*")].flatMap((node) =>
      ["aria-label", "title", "placeholder"].map((name) => node.getAttribute(name) ?? ""));
    const texts = [...dialog.querySelectorAll("*")].flatMap((node) =>
      [...node.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.textContent ?? ""));
    return [...attributes, ...texts].filter((text) => HANGUL.test(text));
  };

  it("빈 창·결과·사용 조건 안내·결과 없음에 한국어가 남지 않는다", () => {
    render(
      <StudioCommandSearchDialog open onClose={vi.fn()} {...handlers}
        inspectorContext={{ hasSelection: false, selectedType: null, drawing: false }} />,
    );
    expect(screen.getByRole("dialog", { name: "Find features and settings" })).toBeTruthy();
    expect(hangulLeft()).toEqual([]);
    for (const query of ["layer", "font", "brush", "blur", "mask", "wet-mix", "tutorial", "zzzzqq"]) {
      fireEvent.change(screen.getByRole("combobox"), { target: { value: query } });
      expect(hangulLeft(), query).toEqual([]);
    }
  });

  it("편집기 밖에서 연 사이트 명령 검색의 편집기 기능 안내도 영어로 보인다", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    Element.prototype.scrollIntoView = vi.fn();
    const { container } = render(
      <Command>
        <Command.List>
          <CommandPaletteUnavailableStudioSection
            items={searchUnavailableStudioFeaturesForDocument("글꼴", "/studio/p/project-1/story")} query="font" onNavigate={vi.fn()} />
        </Command.List>
      </Command>,
    );
    const reasons = container.querySelectorAll("[data-search-unavailable-reason=true]");
    expect(reasons).toHaveLength(1);
    expect(reasons[0]?.textContent).toBe("Canvas tools can't be used in a story or planning document.");
    expect(container.textContent).toContain("Needs: the manuscript editor, editing text or a balloon");
    expect(container.innerHTML).not.toMatch(HANGUL);
  });

  it("영어 이름으로 설정과 튜토리얼을 찾는다", () => {
    const ids = (query: string) => searchStudio(query, {}, studioDiscoverableSearchIndex())
      .sections.flatMap(({ results }) => results).map(({ entry }) => entry.id);
    expect(ids("paragraph alignment")).toContain("inspector.text-align");
    expect(ids("three special rulers")).toContain("tutorial.special-rulers");
  });

  it("쓸 수 없는 명령의 안내와 «모든 도구» 안내도 영어로 보인다", () => {
    act(() => {
      installStudioCommandExecutionBindings([
        { commandId: "filter.gaussian-blur", label: "Gaussian blur", execute: vi.fn(), disabled: true, unavailableReason: "Select an image layer first." },
      ]);
    });
    render(<StudioCommandSearchDialog open onClose={vi.fn()} {...handlers} initialQuery="gaussian blur" />);
    expect(screen.getAllByText("Unavailable").length).toBeGreaterThan(0);
    expect(screen.getByRole("region", { name: "Gaussian blur: requirements and alternatives" }).textContent)
      .toContain("Why: Select an image layer first.");
    expect(hangulLeft()).toEqual([]);
    cleanup();
    const { container } = render(<StudioAllToolsCrossSurfaceGuidance query="gaussian" onUsed={vi.fn()} />);
    expect(container.textContent).toContain("Menu › Canvas & Layer › Filter");
    expect(container.textContent).not.toMatch(HANGUL);
  });
});
