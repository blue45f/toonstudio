// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useLayoutEffect, type ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_EXPANDED_ECOSYSTEM_COMMANDS } from "../shortcuts/studio-expanded-ecosystem-commands";
import { StudioCommandSearchHost } from "../StudioCommandSearchHost";
import { STUDIO_FORBIDDEN_DEFAULT_UI_TERMS } from "../workspace/product-ia";
import { StudioExpandedToolsDrawer } from "./StudioExpandedToolsDrawer";
import {
  clearEcosystemLazyLoaderOverrides,
  registerEcosystemLazyLoaderOverride,
} from "./studio-ecosystem-lazy-registry";
import {
  STUDIO_EXPANDED_TOOL_CATEGORIES,
  countExpandedToolsByCategory,
  filterExpandedTools,
} from "./studio-expanded-tools-catalog";

const commitEscape = vi.hoisted(() => ({ armed: false, sent: false }));

/** 실행 호스트는 지연 로드라 부하가 있으면 기본 1초를 조금 넘긴다(측정 1021–1028ms). 호스트가 붙기를 기다릴 때만 넉넉히 둔다. */
const LAZY_RUNNER_WAIT = { timeout: 5000 } as const;

vi.mock("./StudioExpandedToolRunnerHost", async (importOriginal) => {
  const { StudioExpandedToolRunnerHost: Runner } =
    await importOriginal<typeof import("./StudioExpandedToolRunnerHost")>();
  return {
    StudioExpandedToolRunnerHost: function RunnerCommitProbe(props: ComponentProps<typeof Runner>) {
      useLayoutEffect(() => {
        if (!commitEscape.armed) return;
        commitEscape.armed = false;
        commitEscape.sent = true;
        screen.getByTestId("studio-expanded-tool-runner").dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
      }, []);
      return <Runner {...props} />;
    },
  };
});

afterEach(() => {
  cleanup();
  commitEscape.armed = false;
  commitEscape.sent = false;
  clearEcosystemLazyLoaderOverrides();
});

describe("StudioExpandedToolsDrawer", () => {
  it("앱 이름을 한글 또는 약칭으로 적어도 같은 도구만 같은 순서로 보인다", () => {
    const ids = (query: string) => filterExpandedTools({ categoryId: "all", query }).map((card) => card.command.id);
    const reference = ids("CSP");
    expect(reference.length).toBeGreaterThan(0);
    for (const query of ["클튜", "클립 스튜디오", "클립스튜디오", "Clip Studio Paint"]) {
      expect(ids(query)).toEqual(reference);
    }
    expect(ids("2D paint & adjust")).toEqual(ids("2D 채색·보정"));
  });

  it("다른 제품명의 부분 일치가 일반 채색 분류 검색을 차단하지 않는다", () => {
    const ids = (query: string, categoryId: "all" | "2d-painting" = "all") =>
      filterExpandedTools({ categoryId, query }).map((card) => card.command.id);
    const category = ids("", "2d-painting");
    for (const query of ["paint", "2D paint & adjust", "채색"]) {
      expect(ids(query, "2d-painting")).toHaveLength(category.length);
      expect(ids(query)).toEqual(expect.arrayContaining(category));
    }
    const heavy = ids("HeavyPaint");
    expect(heavy.length).toBeGreaterThan(0);
    expect(heavy.length).toBeLessThan(category.length);
    expect(ids("HEAVYPAINT")).toEqual(heavy);
  });

  it("아래 화살표로 첫 결과로 이동하되 한글 조합 중에는 입력을 유지한다", () => {
    render(<StudioExpandedToolsDrawer open initialQuery="웹툰용 표시 범위" />);
    const search = screen.getByRole("searchbox");
    search.focus();
    fireEvent.keyDown(search, { key: "ArrowDown", isComposing: true });
    fireEvent.keyDown(search, { key: "ArrowDown", keyCode: 229 });
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByTestId("expanded-tool-card-eco.view.webtoon-view-area"));
  });

  it("휴대폰에서 전달받은 검색어와 일치한 도구를 처음부터 보여 준다", () => {
    render(<StudioExpandedToolsDrawer open embeddedInModal initialQuery="휴대폰 한 화면" />);
    const search = screen.getByRole<HTMLInputElement>("searchbox");
    expect(search.value).toBe("휴대폰 한 화면");
    expect(screen.getByTestId("expanded-tool-card-eco.view.webtoon-view-area").textContent).toContain("휴대폰 한 화면 보기");
    fireEvent.click(screen.getByRole("button", { name: "확장 도구 검색 닫기" }));
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(search.value).toBe("");
  });

  it("목록에서 작업 패널과 원고에 반영되지 않는 예시를 구분한다", () => {
    render(<StudioExpandedToolsDrawer open initialCategory="all" />);
    expect(screen.getByText("작업 패널")).toBeTruthy();
    expect(screen.getByText(/예시 보기.*원고/u)).toBeTruthy();
    const cards = screen.getAllByTestId(/^expanded-tool-card-/u);
    expect(cards[0]?.dataset.toolStatus).toBe("ui-ready");
    expect(cards).toHaveLength(STUDIO_EXPANDED_ECOSYSTEM_COMMANDS.length);
    expect(cards.every((card) => card.querySelector("image[data-icon-art]"))).toBe(true);
    const folder = screen.getByTestId("expanded-tool-card-eco.file.clip-vector-sut-import");
    expect(folder.textContent).not.toMatch(/엔진|모듈/u);
    expect(folder.getAttribute("aria-label")).toContain("패널 열기");
    expect(folder.getAttribute("aria-label")).not.toContain("예시");
    expect(folder.title).not.toContain("복원을 시작");
  });

  it("열 수 없는 도구는 실행 화면을 만들거나 최근 도구로 기록하지 않는다", async () => {
    const tool = STUDIO_EXPANDED_ECOSYSTEM_COMMANDS[0]!;
    const onLaunchTool = vi.fn();
    registerEcosystemLazyLoaderOverride(tool.panelLoaderId, async () => ({
      kind: "deferred", loaderId: tool.panelLoaderId, modulePath: "", status: "planned", unavailableReason: "준비 중",
    }));
    render(<StudioExpandedToolsDrawer open initialCategory="all" commands={[tool]} onLaunchTool={onLaunchTool} />);
    const button = screen.getByTestId(`expanded-tool-card-${tool.id}`);
    fireEvent.click(button);
    await waitFor(() => expect(button.getAttribute("aria-busy")).toBe("false"));
    expect(onLaunchTool).not.toHaveBeenCalled();
    expect(screen.getByTestId("expanded-tools-status").textContent).toContain("준비 중");
    expect(screen.getByTestId("studio-expanded-tools-drawer").dataset.activeToolId).toBe("");
  });

  it("확장 생태계 전체 커맨드를 6대 카테고리에 누락 없이 배정하며 금지 UI 용어가 0건이다", () => {
    expect(STUDIO_EXPANDED_TOOL_CATEGORIES).toHaveLength(6);
    const counts = countExpandedToolsByCategory(STUDIO_EXPANDED_ECOSYSTEM_COMMANDS);
    const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
    expect(total).toBe(STUDIO_EXPANDED_ECOSYSTEM_COMMANDS.length);
    expect(total).toBe(80);

    // 80/80 전체 카드가 라이브 로드 상태(planned === 0)여야 한다
    const allCards = filterExpandedTools({ categoryId: "all", query: "" });
    expect(allCards).toHaveLength(80);
    expect(allCards.filter((card) => card.status === "planned")).toHaveLength(0);

    for (const cat of STUDIO_EXPANDED_TOOL_CATEGORIES) {
      expect(counts[cat.id]).toBeGreaterThan(0);
      const lower = `${cat.labelKo} ${cat.aliasChipKo} ${cat.descriptionKo}`.toLowerCase();
      for (const forbidden of STUDIO_FORBIDDEN_DEFAULT_UI_TERMS) {
        expect(lower).not.toContain(forbidden.toLowerCase());
      }
    }

  });

  it("눌러도 아무 일이 없는 단축키를 카드에 붙이거나 검색 안내에 적지 않는다", () => {
    render(<StudioExpandedToolsDrawer open initialCategory="all" onClose={vi.fn()} />);
    const drawer = screen.getByTestId("studio-expanded-tools-drawer");
    expect(drawer.textContent).toContain("여러 레이어 함께 변형");
    expect(drawer.querySelectorAll("[aria-label^='단축키']")).toHaveLength(0);
    expect(drawer.textContent).not.toMatch(/Alt|단축키/u);
    expect(screen.getByTestId("expanded-tools-search-input").getAttribute("placeholder")).not.toContain("단축키");
    // F1과 ⌘K는 이 서랍이 아니라 «기능·설정 찾기»를 연다. 서랍을 여는 단축키는 없다.
    expect(drawer.querySelectorAll("kbd")).toHaveLength(0);
  });

  it("분류 탭은 그림 파일 대신 분류마다 다른 선 글리프를 쓰고, 분류 이름에는 다른 제품 이름이 없다", () => {
    render(<StudioExpandedToolsDrawer open initialCategory="all" onClose={vi.fn()} />);
    const tablist = screen.getByTestId("expanded-tools-category-tabs");
    expect(tablist.querySelectorAll("img")).toHaveLength(0);
    const glyphs = [...tablist.querySelectorAll("svg[data-studio-expanded-category-glyph]")];
    expect(glyphs).toHaveLength(STUDIO_EXPANDED_TOOL_CATEGORIES.length);
    // 같은 모양을 되풀이하지 않는다: 분류마다 lucide 글리프가 다르다.
    expect(new Set(glyphs.map((glyph) => glyph.getAttribute("class")))).toHaveProperty("size", STUDIO_EXPANDED_TOOL_CATEGORIES.length);
    for (const cat of STUDIO_EXPANDED_TOOL_CATEGORIES) {
      expect(cat.aliasChipKo).not.toMatch(/포토샵|크리타|피그마|일러스트|ABLER|블렌더|Plotr|Manyfast|프로덕션/iu);
      expect(cat.labelEn.length).toBeGreaterThan(0);
    }
  });

  it("6대 카테고리 탭은 순수 한국어 작가명만 노출하며 경쟁 툴 별칭 검색은 100% 매칭한다", () => {
    const onClose = vi.fn();
    render(<StudioExpandedToolsDrawer open initialCategory="bg3d-dcc" onClose={onClose} />);

    // 기본 가시 DOM에 경쟁사 브랜드명이 노출되지 않아야 한다.
    const tablist = screen.getByTestId("expanded-tools-category-tabs");
    const visibleTabText = tablist.textContent ?? "";
    for (const cat of STUDIO_EXPANDED_TOOL_CATEGORIES) {
      expect(visibleTabText).toContain(cat.labelKo);
    }
    expect(visibleTabText).not.toMatch(
      /Photoshop|Figma|Blender|ABLER|SHAPER|VRoid|Plotr|Manyfast|포토샵|크리타|피그마|일러스트|블렌더/iu,
    );

    const bgTab = screen.getByTestId("expanded-tools-tab-bg3d-dcc");
    expect(bgTab.getAttribute("aria-selected")).toBe("true");
    expect(bgTab.getAttribute("data-active-baseline")).toBe("inset-lavender-2px");

    // 화살표 오른쪽으로 다음 카테고리(character-3d) 이동
    fireEvent.keyDown(bgTab, { key: "ArrowRight" });
    const charTab = screen.getByTestId("expanded-tools-tab-character-3d");
    expect(charTab.getAttribute("aria-selected")).toBe("true");
    expect(charTab.getAttribute("data-active-baseline")).toBe("inset-lavender-2px");

    // 경쟁 툴 별칭 검색 ("Shaper", "Photoshop", "Blender", "Plotr", "Manyfast")은 100% 매칭 유지
    const searchInput = screen.getByTestId("expanded-tools-search-input");
    for (const aliasQuery of ["Shaper", "Photoshop", "Blender", "Plotr", "Manyfast"]) {
      fireEvent.change(searchInput, { target: { value: aliasQuery } });
      const matches = filterExpandedTools({ categoryId: "all", query: aliasQuery });
      expect(matches.length, aliasQuery).toBeGreaterThan(0);
      expect(screen.getByTestId("expanded-tools-grid").querySelectorAll("button").length).toBe(matches.length);
    }
    expect(screen.getByTestId("expanded-tools-tab-all").getAttribute("aria-selected")).toBe("true");
    fireEvent.change(searchInput, { target: { value: "" } });
    expect(charTab.getAttribute("aria-selected")).toBe("true");

    // Escape 키로 서랍 닫기
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("분류에서 연속 화살표와 Home·End로 선택·초점을 옮기고 가려진 탭을 표시한다", () => {
    render(<StudioExpandedToolsDrawer open embeddedInModal initialCategory="bg3d-dcc" />);
    const rail = screen.getByRole("tablist");
    const tabs = screen.getAllByRole<HTMLButtonElement>("tab");
    const all = screen.getByTestId("expanded-tools-tab-all");
    const bg = screen.getByTestId("expanded-tools-tab-bg3d-dcc");
    const character = screen.getByTestId("expanded-tools-tab-character-3d");
    const story = screen.getByTestId("expanded-tools-tab-story-planning");
    const motion = screen.getByTestId("expanded-tools-tab-motion-production");
    vi.spyOn(rail, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 300, 48));
    for (const [tab, left] of [[all, 0], [character, 280], [story, 380], [motion, 480]] as const) {
      vi.spyOn(tab, "getBoundingClientRect").mockImplementation(() => new DOMRect(left - rail.scrollLeft, 0, 100, 48));
    }

    function press(key: string): void {
      fireEvent.keyDown(document.activeElement ?? document.body, { key });
    }
    function expectTab(target: HTMLElement, scrollLeft: number): void {
      expect(document.activeElement).toBe(target);
      expect(tabs.filter((tab) => tab.getAttribute("aria-selected") === "true")).toEqual([target]);
      expect(tabs.filter((tab) => tab.tabIndex === 0)).toEqual([target]);
      expect(rail.scrollLeft).toBe(scrollLeft);
    }

    bg.focus();
    press("ArrowRight");
    expectTab(character, 80);
    press("ArrowRight");
    expectTab(story, 180);
    press("Home");
    expectTab(all, 0);
    rail.scrollLeft = 64;
    press("Home");
    expectTab(all, 0);
    press("End");
    expectTab(motion, 280);
    press("ArrowRight");
    expectTab(all, 0);
    press("ArrowLeft");
    expectTab(motion, 280);
  });

  it("카드 호버 예열 및 클릭 시 동적 로더를 호출하고 상태를 안내한다", async () => {
    const mockModule = { StudioTestLaunchToken: "ok" };
    const importer = vi.fn(async () => mockModule);
    const targetCmd = STUDIO_EXPANDED_ECOSYSTEM_COMMANDS[0];
    registerEcosystemLazyLoaderOverride(targetCmd.panelLoaderId, importer);

    const onLaunchTool = vi.fn();
    render(
      <StudioExpandedToolsDrawer
        open
        initialCategory="all"
        commands={[targetCmd]}
        onLaunchTool={onLaunchTool}
      />,
    );

    const card = screen.getByTestId(`expanded-tool-card-${targetCmd.id}`);
    fireEvent.mouseEnter(card);
    fireEvent.click(card);

    await waitFor(() => {
      expect(onLaunchTool).toHaveBeenCalledWith(targetCmd, mockModule);
    });
    expect(importer).toHaveBeenCalledOnce();
    expect(screen.getByTestId("expanded-tools-status").textContent).toContain("원고와 브러시 가져오기");
  });

  it.each(["search", "category"] as const)("%s 필터를 바꾸면 늦게 끝난 이전 도구 열기를 무시한다", async (filter) => {
    const head = STUDIO_EXPANDED_ECOSYSTEM_COMMANDS.find((command) => command.id === "eco.3d.head-mixer");
    if (!head) throw new Error("두상 믹서 커맨드를 찾을 수 없습니다.");
    const loadedModule = { testToken: "head-mixer" };
    const pending = Promise.withResolvers<typeof loadedModule>();
    registerEcosystemLazyLoaderOverride(head.panelLoaderId, () => pending.promise);
    const onLaunchTool = vi.fn();
    render(<StudioExpandedToolsDrawer open initialCategory="character-3d" commands={[head]} onLaunchTool={onLaunchTool} />);

    const cardId = `expanded-tool-card-${head.id}`;
    const card = screen.getByTestId(cardId);
    fireEvent.click(card);
    expect(card.getAttribute("aria-busy")).toBe("true");

    const search = screen.getByTestId("expanded-tools-search-input");
    const nextTab = screen.getByTestId("expanded-tools-tab-story-planning");
    if (filter === "search") {
      search.focus();
      fireEvent.change(search, { target: { value: "일치하지 않는 도구 이름" } });
    } else {
      const selectedTab = screen.getByTestId("expanded-tools-tab-character-3d");
      selectedTab.focus();
      fireEvent.keyDown(selectedTab, { key: "ArrowRight" });
    }
    expect(screen.queryByTestId(cardId)).toBeNull();
    const status = screen.getByTestId("expanded-tools-status");
    const filteredStatus = status.textContent;

    await act(async () => {
      if (filter === "search") pending.resolve(loadedModule);
      else pending.reject(new Error("오래된 로드 실패"));
    });

    expect(onLaunchTool).not.toHaveBeenCalled();
    expect(screen.queryByTestId("studio-expanded-tool-runner")).toBeNull();
    expect(document.activeElement).toBe(filter === "search" ? search : nextTab);
    expect(status.textContent).toBe(filteredStatus);
    expect(status.textContent).toContain("도구 열기를 취소했어요");
    expect(status.textContent).not.toContain(head.koreanLabel);
  });

  it.each(["same-category", "equivalent-query"] as const)("%s 필터와 한글 조합 키는 진행 중인 도구 열기를 유지한다", async (filter) => {
    const head = STUDIO_EXPANDED_ECOSYSTEM_COMMANDS.find((command) => command.id === "eco.3d.head-mixer");
    if (!head) throw new Error("두상 믹서 커맨드를 찾을 수 없습니다.");
    const loadedModule = { testToken: "head-mixer" };
    const pending = Promise.withResolvers<typeof loadedModule>();
    registerEcosystemLazyLoaderOverride(head.panelLoaderId, () => pending.promise);
    const onClose = vi.fn();
    const onLaunchTool = vi.fn();
    render(<StudioExpandedToolsDrawer open initialCategory="character-3d"
      initialQuery={filter === "equivalent-query" ? "Shaper" : ""} commands={[head]} onClose={onClose} onLaunchTool={onLaunchTool} />);

    const card = screen.getByTestId(`expanded-tool-card-${head.id}`);
    fireEvent.click(card);
    const search = screen.getByTestId("expanded-tools-search-input");
    const tab = screen.getByTestId(`expanded-tools-tab-${filter === "equivalent-query" ? "all" : "character-3d"}`);
    if (filter === "same-category") fireEvent.click(tab);
    else fireEvent.change(search, { target: { value: "  SHAPER  " } });
    fireEvent.keyDown(tab, { key: "ArrowRight", isComposing: true });
    fireEvent.keyDown(search, { key: "Escape", isComposing: true });

    expect(tab.getAttribute("aria-selected")).toBe("true");
    expect(card.getAttribute("aria-busy")).toBe("true");
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => pending.resolve(loadedModule));
    expect(onLaunchTool).toHaveBeenCalledExactlyOnceWith(head, loadedModule);
  });

  it.each(["desktop", "mobile", "mobile-search"] as const)("%s 목록에서 실행 카드가 사라지면 남은 탐색 도구로 초점을 복원한다", async (mode) => {
    const head = STUDIO_EXPANDED_ECOSYSTEM_COMMANDS.find((command) => command.id === "eco.3d.head-mixer");
    if (!head) throw new Error("두상 믹서 커맨드를 찾을 수 없습니다.");
    const onClose = vi.fn();
    const props = { open: true, initialCategory: "character-3d", embeddedInModal: mode !== "desktop", onClose } as const;
    const { rerender } = render(<StudioExpandedToolsDrawer {...props} commands={[head]} />);
    if (mode === "mobile-search") fireEvent.click(screen.getByRole("button", { name: /^확장 도구 검색$/u }));
    fireEvent.click(screen.getByTestId(`expanded-tool-card-${head.id}`));
    const runner = await screen.findByTestId("studio-expanded-tool-runner", {}, LAZY_RUNNER_WAIT);

    rerender(<StudioExpandedToolsDrawer {...props} commands={[]} />);
    fireEvent.keyDown(runner, { key: "Escape" });

    expect(screen.queryByTestId("studio-expanded-tool-runner")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId(mode === "mobile"
      ? "expanded-tools-tab-character-3d" : "expanded-tools-search-input"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("닫힘 상태(open=false)에서는 DOM을 마운트하지 않는다", () => {
    render(<StudioExpandedToolsDrawer open={false} />);
    expect(screen.queryByTestId("studio-expanded-tools-drawer")).toBeNull();
  });

  it("도구 카드 클릭 시 인터랙티브 실행 호스트가 열리고 Escape 1회로 목록·포커스 복원, 2회로 서랍을 닫는다", async () => {
    const headCmd = STUDIO_EXPANDED_ECOSYSTEM_COMMANDS.find(
      (cmd) => cmd.panelLoaderId === "head-mixer-3d-panel",
    );
    if (!headCmd) throw new Error("head-mixer-3d-panel 커맨드를 찾을 수 없습니다.");

    const onClose = vi.fn();
    const onLaunchTool = vi.fn();
    render(
      <StudioExpandedToolsDrawer
        open
        initialCategory="all"
        commands={[headCmd]}
        onClose={onClose}
        onLaunchTool={onLaunchTool}
      />,
    );

    const card = screen.getByTestId(`expanded-tool-card-${headCmd.id}`);
    fireEvent.click(card);

    // 지연 로드된 러너 호스트와 실제 3D 두상 믹서 패널이 마운트되어야 한다
    const runner = await screen.findByTestId("studio-expanded-tool-runner", {}, LAZY_RUNNER_WAIT);
    expect(runner.getAttribute("data-runner-tool-id")).toBe(headCmd.id);
    expect(screen.getByTestId("studio-3d-head-mixer-panel")).toBeTruthy();
    expect(onLaunchTool).toHaveBeenCalledOnce();

    // 1차 Escape: 도구 목록으로 복귀하고 직전 카드 버튼에 포커스가 복원되어야 한다 (서랍 미닫힘)
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("studio-expanded-tool-runner")).toBeNull();
    });
    expect(onClose).not.toHaveBeenCalled();

    const restoredCard = screen.getByTestId(`expanded-tool-card-${headCmd.id}`);
    expect(document.activeElement).toBe(restoredCard);

    // 2차 Escape: 목록 상태에서 서랍을 닫아야 한다
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("StudioCommandSearchHost에서 도구를 실행하면 최근 실행 도구 상태를 기록하고 2단계 Escape로 복귀·닫기한다", async () => {
    render(<StudioCommandSearchHost />);
    expect(screen.queryByTestId("studio-expanded-tools-drawer")).toBeNull();

    const launcher = screen.getByTestId("studio-expanded-tools-launcher");
    fireEvent.click(launcher);

    const drawer = await screen.findByTestId("studio-expanded-tools-drawer");
    expect(drawer).toBeTruthy();

    // 전체 탭으로 전환 후 3D 두상 믹서 실행
    fireEvent.click(screen.getByTestId("expanded-tools-tab-all"));
    const headCmd = STUDIO_EXPANDED_ECOSYSTEM_COMMANDS.find(
      (cmd) => cmd.panelLoaderId === "head-mixer-3d-panel",
    );
    if (!headCmd) throw new Error("head-mixer-3d-panel 커맨드를 찾을 수 없습니다.");

    fireEvent.click(screen.getByTestId(`expanded-tool-card-${headCmd.id}`));
    await screen.findByTestId("studio-expanded-tool-runner", {}, LAZY_RUNNER_WAIT);

    expect(launcher.getAttribute("data-recent-expanded-tool")).toBe(headCmd.id);
    expect(launcher.getAttribute("title")).toContain(headCmd.koreanLabel);

    // 1차 Escape: 목록 복귀(서랍 유지)
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("studio-expanded-tool-runner")).toBeNull();
    });
    expect(screen.getByTestId("studio-expanded-tools-drawer")).toBeTruthy();

    // 2차 Escape: 서랍 닫기
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("studio-expanded-tools-drawer")).toBeNull();
    });
  });

  it("실행 패널이 붙는 프레임의 첫 Escape에서 서랍을 닫지 않고 목록과 카드 포커스를 복구한다", async () => {
    const headCmd = STUDIO_EXPANDED_ECOSYSTEM_COMMANDS.find((cmd) => cmd.panelLoaderId === "head-mixer-3d-panel");
    if (!headCmd) throw new Error("head-mixer-3d-panel 커맨드를 찾을 수 없습니다.");
    const cardId = `expanded-tool-card-${headCmd.id}`;
    async function openDrawerAndLaunch() {
      fireEvent.click(screen.getByTestId("studio-expanded-tools-launcher"));
      await screen.findByTestId("studio-expanded-tools-drawer");
      fireEvent.click(screen.getByTestId("expanded-tools-tab-all"));
      fireEvent.click(screen.getByTestId(cardId));
    }

    const warm = render(<StudioCommandSearchHost />);
    await openDrawerAndLaunch();
    await screen.findByTestId("studio-expanded-tool-runner", {}, LAZY_RUNNER_WAIT);
    warm.unmount();

    render(<StudioCommandSearchHost />);
    commitEscape.armed = true;
    await openDrawerAndLaunch();
    await waitFor(() => {
      expect(commitEscape.sent).toBe(true);
      expect(screen.getByTestId("studio-expanded-tools-launcher").getAttribute("aria-expanded")).toBe("true");
      expect(screen.queryByTestId("studio-expanded-tool-runner")).toBeNull();
      expect(document.activeElement).toBe(screen.getByTestId(cardId));
    });

    fireEvent.keyDown(document.activeElement ?? window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("studio-expanded-tools-drawer")).toBeNull());
  });
});
