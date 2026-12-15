// @vitest-environment jsdom

/**
 * Menubar interaction contract measured in a real browser against the shipped build:
 * clicking a neighbouring title while a menu is open switched nothing (hover opened the
 * menu, then the click's own toggle closed it), Tab from inside an open panel dropped
 * focus on BODY while leaving the panel open, and the ungrouped bar exposed 18 tab stops with no
 * menubar semantics. Each test below fails without the corresponding fix.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioCommandExecutionBindings } from "../hardware/command-execution-registry";
import { createStudioMainMenuPresentation } from "../studio-main-menu-presentation";
import { StudioMainMenu } from "./StudioMainMenu";
import { StudioToolHintPreferencesProvider } from "../inspector/StudioToolHint";

import type { StudioMainMenuGroup } from "./main-menu-model";

const preloadStudioFilterDialog = vi.hoisted(() => vi.fn());
vi.mock("../filter/filter-dialog-intent", () => ({
  useStudioFilterDialogIntent: () => preloadStudioFilterDialog,
}));

vi.mock("../render/studio-raster-retouch-preload", () => ({
  preloadStudioRasterRetouchRuntime: vi.fn(async () => undefined),
}));

const GROUPS: readonly StudioMainMenuGroup[] = [
  {
    id: "file",
    label: "파일",
    items: [{ id: "save", label: "초안 저장", onSelect: vi.fn() }],
  },
  {
    id: "edit",
    label: "편집",
    items: [{ id: "undo", label: "실행취소", onSelect: vi.fn() }],
  },
  {
    id: "view",
    label: "보기",
    items: [{ id: "zoom-in", label: "확대", onSelect: vi.fn() }],
  },
];

function renderMenu(groups: readonly StudioMainMenuGroup[] = GROUPS) {
  return render(
    <StudioToolHintPreferencesProvider mode="off" touchHoldDelayMs={640} reduceMotion>
      <StudioMainMenu groups={groups} />
    </StudioToolHintPreferencesProvider>
  );
}

function trigger(label: string): HTMLElement {
  return screen.getByRole("menuitem", { name: label });
}

function openPanelLabels(): string[] {
  return screen
    .queryAllByRole("menu")
    .map((panel) => panel.getAttribute("aria-label") ?? "");
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("StudioMainMenu menubar interaction", () => {
  it.each(["focus", "pointerEnter", "pointerDown", "click"] as const)(
    "preloads the filter dialog on Effects %s without loading it on mount or other menu intent",
    (intent) => {
      const onSelect = vi.fn();
      renderMenu([
        ...GROUPS,
        {
          id: "filter",
          label: "효과",
          items: [{ id: "gaussian-blur", label: "가우시안 블러", onSelect }],
        },
      ]);
      expect(preloadStudioFilterDialog).not.toHaveBeenCalled();
      fireEvent[intent](trigger("파일"), { button: 0 });
      expect(preloadStudioFilterDialog).not.toHaveBeenCalled();
      fireEvent[intent](trigger("효과"), { button: 0 });
      expect(preloadStudioFilterDialog).toHaveBeenCalled();
      expect(onSelect).not.toHaveBeenCalled();
    },
  );

  it("draws no hidden row in the menu list while search keeps executing the same row", () => {
    const hiddenSelect = vi.fn();
    const groups: readonly StudioMainMenuGroup[] = [
      ...GROUPS.slice(0, 2),
      {
        id: "view",
        label: "보기",
        items: [
          { id: "zoom-in", label: "확대", onSelect: vi.fn() },
          { id: "self-check", commandId: "view.self-check", label: "세션 점검", hidden: true, onSelect: hiddenSelect },
        ],
      },
    ];
    renderMenu(groups);
    fireEvent.click(trigger("보기"));
    const panel = screen.getByRole("menu", { name: "보기" });
    expect(within(panel).getAllByRole("menuitem").map((item) => item.getAttribute("data-studio-menu-item-id"))).toEqual(["zoom-in"]);
    expect(within(panel).queryByText("세션 점검")).toBeNull();
    // 같은 그룹을 받는 명령 검색 실행 목록에는 그대로 남아 같은 onSelect를 부른다.
    const binding = createStudioCommandExecutionBindings(groups).find((entry) => entry.commandId === "view.self-check");
    expect(binding?.label).toBe("세션 점검");
    binding?.execute();
    expect(hiddenSelect).toHaveBeenCalledOnce();
  });

  it("switches to a neighbouring menu when its title is clicked while another menu is open", () => {
    renderMenu();

    fireEvent.click(trigger("파일"));
    expect(openPanelLabels()).toEqual(["파일"]);

    // A real click carries the cursor over the title first, so hover switching has already
    // opened the target menu by the time the click lands.
    fireEvent.mouseMove(trigger("편집"), { clientX: 80, clientY: 16 });
    expect(openPanelLabels()).toEqual(["편집"]);
    fireEvent.click(trigger("편집"));
    expect(openPanelLabels()).toEqual(["편집"]);

    fireEvent.mouseMove(trigger("보기"), { clientX: 120, clientY: 16 });
    fireEvent.click(trigger("보기"));
    expect(openPanelLabels()).toEqual(["보기"]);
  });

  it("keeps the chosen menu when scrolling moves another title under a stationary pointer", () => {
    renderMenu();
    const file = trigger("파일");
    const edit = trigger("편집");
    fireEvent.mouseMove(file, { clientX: 80, clientY: 16 });
    fireEvent.click(file);
    const save = screen.getByRole("menuitem", { name: "초안 저장" });
    expect(document.activeElement).toBe(save);

    // Browser scroll anchoring emits boundary events when the lane shifts under the pointer,
    // without any mousemove. Preserve both the selected group and keyboard focus in its panel.
    fireEvent.mouseLeave(file, { clientX: 80, clientY: 16 });
    fireEvent.mouseEnter(edit, { clientX: 80, clientY: 16 });
    expect(openPanelLabels()).toEqual(["파일"]);
    expect(document.activeElement).toBe(save);

    // Moving within the new title is intentional hover switching, and a following click commits it.
    fireEvent.mouseMove(edit, { clientX: 81, clientY: 16 });
    expect(openPanelLabels()).toEqual(["편집"]);
    fireEvent.click(edit);
    expect(openPanelLabels()).toEqual(["편집"]);
  });

  it("still toggles a menu closed when its own title is clicked twice", () => {
    renderMenu();

    fireEvent.click(trigger("파일"));
    expect(openPanelLabels()).toEqual(["파일"]);
    fireEvent.click(trigger("파일"));
    expect(openPanelLabels()).toEqual([]);
  });

  it("closes a hover-revealed menu once the pointer has left and come back to click it", () => {
    renderMenu();

    fireEvent.click(trigger("파일"));
    fireEvent.mouseMove(trigger("편집"), { clientX: 80, clientY: 16 });
    expect(openPanelLabels()).toEqual(["편집"]);

    // Pointer left both the title and its panel: the next click is an ordinary toggle.
    fireEvent.mouseLeave(trigger("편집"), { clientX: 999, clientY: 999 });
    fireEvent.click(trigger("편집"));
    expect(openPanelLabels()).toEqual([]);
  });

  it("dismisses the menu and returns focus to its title when Tab is pressed inside a panel", () => {
    renderMenu();

    const file = trigger("파일");
    fireEvent.focus(file);
    fireEvent.keyDown(file, { key: "ArrowDown" });
    const save = screen.getByRole("menuitem", { name: "초안 저장" });
    expect(document.activeElement).toBe(save);

    fireEvent.keyDown(save, { key: "Tab" });
    expect(openPanelLabels()).toEqual([]);
    expect(document.activeElement).toBe(file);
    expect(document.activeElement).not.toBe(document.body);
  });

  it("does not leave a panel open when Tab moves focus off an open title", () => {
    renderMenu();

    const file = trigger("파일");
    fireEvent.click(file);
    expect(openPanelLabels()).toEqual(["파일"]);

    fireEvent.keyDown(file, { key: "Tab" });
    expect(openPanelLabels()).toEqual([]);
  });

  it("exposes WAI-ARIA menubar semantics with exactly one roving tab stop", () => {
    const manyGroups = Array.from({ length: 18 }, (_, index) => ({
      id: `group-${index}`,
      label: `그룹 ${index}`,
      items: [{ id: `item-${index}`, label: `항목 ${index}`, onSelect: vi.fn() }],
    }));
    renderMenu(manyGroups);

    const menubar = screen.getByRole("menubar");
    const triggers = within(menubar).getAllByRole("menuitem");
    expect(triggers).toHaveLength(18);
    expect(triggers.every((el) => el.getAttribute("aria-haspopup") === "menu")).toBe(true);
    expect(triggers.filter((el) => el.tabIndex === 0)).toHaveLength(1);
    expect(triggers[0]?.tabIndex).toBe(0);
  });

  it("moves the single tab stop with ArrowRight so every group stays reachable", () => {
    const manyGroups = Array.from({ length: 18 }, (_, index) => ({
      id: `group-${index}`,
      label: `그룹 ${index}`,
      items: [{ id: `item-${index}`, label: `항목 ${index}`, onSelect: vi.fn() }],
    }));
    renderMenu(manyGroups);

    const menubar = screen.getByRole("menubar");
    const triggers = within(menubar).getAllByRole("menuitem");
    const visited: string[] = [];

    triggers[0]!.focus();
    for (let step = 0; step < triggers.length; step += 1) {
      const active = document.activeElement as HTMLElement | null;
      visited.push(active?.getAttribute("data-studio-main-menu-trigger") ?? "");
      expect(active?.tabIndex).toBe(0);
      expect(
        within(menubar).getAllByRole("menuitem").filter((el) => el.tabIndex === 0)
      ).toHaveLength(1);
      fireEvent.keyDown(active!, { key: "ArrowRight" });
    }

    expect(new Set(visited).size).toBe(18);
    expect(visited[0]).toBe("group-0");
    expect(visited.at(-1)).toBe("group-17");
  });
});

/**
 * Workflow composites concatenate related catalogue groups into one dropdown and
 * name every source as an accessible section. Rows remain one flat menuitem sequence,
 * so keyboard navigation crosses section boundaries without changing command ids.
 */
describe("StudioMainMenu composite dropdown sections", () => {
  const CATALOGUE: readonly StudioMainMenuGroup[] = [
    {
      id: "layer",
      label: "레이어",
      items: [
        { id: "bring-front", label: "맨 위로", onSelect: vi.fn() },
        { id: "send-back", label: "맨 뒤로", onSelect: vi.fn() },
      ],
    },
    {
      id: "view",
      label: "보기",
      items: [{ id: "zoom-in", label: "확대", onSelect: vi.fn() }],
    },
    {
      id: "canvas",
      label: "캔버스",
      items: [
        { id: "canvas-size", label: "캔버스 크기…", onSelect: vi.fn() },
        { id: "canvas-rotate", label: "캔버스 회전", onSelect: vi.fn() },
      ],
    },
    {
      id: "window",
      label: "창",
      items: [{ id: "reference", label: "참고 이미지", onSelect: vi.fn() }],
    },
  ];

  function presentedGroups(): readonly StudioMainMenuGroup[] {
    return createStudioMainMenuPresentation(CATALOGUE).groups;
  }

  function openPanel(title: string): HTMLElement {
    renderMenu(presentedGroups());
    fireEvent.click(trigger(title));
    return screen.getByRole("menu", { name: title });
  }

  function renderComposite(): HTMLElement {
    const view = presentedGroups().find((group) => group.id === "view");
    expect(view?.label).toBe("보기");
    expect(view?.items).toHaveLength(2);
    return openPanel("보기");
  }

  function sectionWrappers(panel: HTMLElement): HTMLElement[] {
    return Array.from(
      panel.querySelectorAll<HTMLElement>("[data-studio-main-menu-section-group]"),
    );
  }

  it("names each source group as a labelled section inside the workflow menu", () => {
    const panel = renderComposite();
    const sections = sectionWrappers(panel);

    expect(sections.map((section) => section.getAttribute("data-studio-main-menu-section-group")))
      .toEqual(["보기", "창"]);
    expect(sections.map((section) => section.getAttribute("role"))).toEqual([
      "group",
      "group",
    ]);
    expect(
      within(panel)
        .getByRole("group", { name: "창" })
        .contains(screen.getByRole("menuitem", { name: "참고 이미지" })),
    ).toBe(true);
  });

  it("keeps section captions in the accessibility tree", () => {
    const panel = renderComposite();
    const captions = panel.querySelectorAll("[data-studio-main-menu-section]");

    expect(captions).toHaveLength(2);
    for (const caption of captions) {
      expect(caption.getAttribute("aria-hidden")).toBeNull();
      expect(caption.id).not.toBe("");
      expect(caption.closest("[role='group']")?.getAttribute("aria-labelledby")).toBe(caption.id);
    }
  });

  it("keeps a flat row order that arrow keys traverse across sections", () => {
    const panel = renderComposite();
    const items = within(panel).getAllByRole("menuitem");

    expect(items.map((item) => item.getAttribute("data-studio-menu-item-id"))).toEqual([
      "zoom-in",
      "reference",
    ]);
    expect(items.map((item) => item.getAttribute("data-studio-main-menu-item-index"))).toEqual([
      "0",
      "1",
    ]);

    items[0]!.focus();
    fireEvent.keyDown(items[0]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(document.activeElement).toBe(items[0]);
  });

  it("keeps canvas commands reachable under the dedicated Canvas title", () => {
    const panel = openPanel("캔버스");
    expect(within(panel).getAllByRole("menuitem").map((item) => item.getAttribute("data-studio-menu-item-id"))).toEqual(["canvas-size", "canvas-rotate"]);
  });

  it("does not invent section wrappers for standalone Layer", () => {
    const panel = openPanel("레이어");

    expect(sectionWrappers(panel)).toHaveLength(0);
    expect(panel.querySelectorAll("[data-studio-main-menu-section]")).toHaveLength(0);
    expect(within(panel).queryAllByRole("group")).toHaveLength(0);
    expect(
      within(panel)
        .getAllByRole("menuitem")
        .map((item) => item.getAttribute("data-studio-menu-item-id")),
    ).toEqual(["bring-front", "send-back"]);
  });
});
