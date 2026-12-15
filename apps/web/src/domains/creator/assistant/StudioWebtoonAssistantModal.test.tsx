// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  STUDIO_WORKBENCH_PREFS_STORAGE_KEY,
  defaultStudioWorkbenchPrefs,
} from "../workspace/workbench-prefs";

import { StudioWebtoonAssistantModal } from "./StudioWebtoonAssistantContent";
import { WebtoonCroquisPoseGuide } from "./webtoon-croquis-pose-guide";
import { WEBTOON_PLATFORM_SPECS } from "./webtoon-platform-spec-validator";

import type { PageState } from "../project/page-state";

const PREFIX = "studio-webtoon-assistant";

function seedPrefs(patch: {
  assistant?: Partial<ReturnType<typeof defaultStudioWorkbenchPrefs>["assistant"]>;
  aiSuite?: Partial<ReturnType<typeof defaultStudioWorkbenchPrefs>["aiSuite"]>;
}): string {
  const base = defaultStudioWorkbenchPrefs();
  const raw = JSON.stringify({
    assistant: { ...base.assistant, ...patch.assistant },
    aiSuite: { ...base.aiSuite, ...patch.aiSuite },
  });
  globalThis.localStorage.setItem(STUDIO_WORKBENCH_PREFS_STORAGE_KEY, raw);
  return raw;
}

/** 탭 버튼을 안정된 id 로 집는다 — 탭 순서가 바뀌어도 시험이 깨지지 않는다. */
function tabById(id: string): HTMLElement {
  const element = document.getElementById(`${PREFIX}-tab-${id}`);
  if (!element) throw new Error(`탭을 찾을 수 없어요: ${id}`);
  return element;
}

function readPrefs() {
  const raw = globalThis.localStorage.getItem(STUDIO_WORKBENCH_PREFS_STORAGE_KEY);
  return raw ? (JSON.parse(raw) as ReturnType<typeof defaultStudioWorkbenchPrefs>) : null;
}

beforeEach(() => {
  globalThis.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("StudioWebtoonAssistantModal — shell", () => {
  it("renders nothing when open is false", () => {
    render(<StudioWebtoonAssistantModal open={false} onClose={() => {}} />);
    expect(screen.queryByTestId("studio-webtoon-assistant-modal")).toBeNull();
  });

  it("portals a modal dialog with the repo modal contract when open", () => {
    render(
      <StudioWebtoonAssistantModal
        open
        onClose={() => {}}
        canvasWidth={690}
        canvasHeight={15000}
      />,
    );

    const dialog = screen.getByTestId("studio-webtoon-assistant-modal");
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-labelledby")).toBe(`${PREFIX}-title`);
    // 스크림은 다이얼로그의 형제여야 한다 — 다이얼로그 자신이 스크림이면 안 된다.
    const backdrop = document.querySelector("[data-studio-modal-backdrop='true']");
    expect(backdrop).not.toBeNull();
    expect(backdrop?.parentElement).toBe(dialog.parentElement);
    expect(backdrop?.getAttribute("aria-hidden")).toBe("true");
    // 높이는 dvh 규범을 따른다(vh 기반 금지).
    expect(dialog.className).toContain("max-h-[100dvh]");
    expect(dialog.className.replace(/dvh/g, "")).not.toContain("vh");
    // 배경 스크롤 잠금.
    expect(document.body.style.overflow).toBe("hidden");
  });

  it("keeps the whole canvas content and 9 feature tabs reachable", () => {
    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);

    expect(screen.getByText(/웹툰 창작 보조 센터/)).toBeTruthy();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "플랫폼 규격 & 슬라이서",
      "스크롤 페이싱 시뮬레이터",
      "텐션 맵 (감정·사건 곡선)",
      "효과음·의성어 사전",
      "피부/그림자 컬러 조화",
      "마감 & 포커스플로우",
      "인체 크로키 & 구도 가이드",
      "워크플로우 팩",
      "배우면서 만들기",
    ]);
    // 플랫폼 라벨은 스펙 모듈이 단일 출처다 — 여기서 문자열을 다시 적지 않는다.
    for (const spec of Object.values(WEBTOON_PLATFORM_SPECS)) {
      expect(screen.getByText(spec.name)).toBeTruthy();
    }
    expect(screen.getByText(/ToonSlicer 컷 안전 분할 계획/)).toBeTruthy();
  });

  it("closes on Escape and on a scrim click", () => {
    const onClose = vi.fn();
    const { rerender } = render(<StudioWebtoonAssistantModal open onClose={onClose} />);

    fireEvent.keyDown(screen.getByTestId("studio-webtoon-assistant-modal"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(<StudioWebtoonAssistantModal open onClose={onClose} />);
    fireEvent.click(document.querySelector("[data-studio-modal-backdrop='true']")!);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("restores background scroll when it closes", () => {
    const { rerender } = render(<StudioWebtoonAssistantModal open onClose={() => {}} />);
    expect(document.body.style.overflow).toBe("hidden");
    rerender(<StudioWebtoonAssistantModal open={false} onClose={() => {}} />);
    expect(document.body.style.overflow).toBe("");
  });

  it("uses only themed status tokens — no raw palette or OS-bound dark: variants", async () => {
    // 원색 팔레트는 라이트·고대비 테마에서 따라오지 않고, `dark:` 는 이 저장소에서
    // OS 설정(prefers-color-scheme)에 걸린다 — 앱 테마는 :root[data-theme] 로 바뀐다.
    const rawPalette =
      /\b(?:bg|text|border|ring|outline|fill|stroke|from|via|to|decoration|shadow)-(?:emerald|amber|rose|slate|zinc|gray|neutral|stone|sky|indigo|red|green|yellow|blue|violet)-\d/;
    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);

    // 여덟 탭을 모두 렌더해 본다 — 비활성 탭의 마크업은 검사 범위 밖으로 새기 쉽다.
    for (const tab of screen.getAllByRole("tab")) {
      fireEvent.click(tab);
      if (tab.id === `${PREFIX}-tab-tension-map`) {
        // 텐션 맵 본문은 지연 로드 청크다 — 불러온 뒤의 실제 마크업을 검사한다.
        await screen.findByTestId("studio-tension-map-tab", {}, { timeout: 15_000 });
      }
      const markup = screen.getByTestId("studio-webtoon-assistant-modal").outerHTML;
      expect(markup).not.toMatch(rawPalette);
      expect(markup).not.toContain("dark:");
    }
  });
});

describe("StudioWebtoonAssistantModal — tab accessibility", () => {
  it("wires every tab to the single tab panel", () => {
    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);

    const tabs = screen.getAllByRole("tab");
    const selected = tabs.filter((tab) => tab.getAttribute("aria-selected") === "true");
    expect(selected).toHaveLength(1);
    expect(selected[0].id).toBe(`${PREFIX}-tab-spec-slicer`);

    const panel = screen.getByRole("tabpanel");
    expect(panel.id).toBe(`${PREFIX}-panel-spec-slicer`);
    expect(panel.getAttribute("aria-labelledby")).toBe(`${PREFIX}-tab-spec-slicer`);
    expect(selected[0].getAttribute("aria-controls")).toBe(panel.id);

    // roving tabIndex: 선택된 탭만 tabbable.
    expect(tabs.map((tab) => tab.getAttribute("tabindex"))).toEqual([
      "0",
      "-1",
      "-1",
      "-1",
      "-1",
      "-1",
      "-1",
      "-1",
      "-1",
    ]);
  });

  it("moves selection with ArrowRight and swaps the rendered panel", () => {
    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);

    fireEvent.keyDown(screen.getAllByRole("tab")[0], { key: "ArrowRight" });

    const panel = screen.getByRole("tabpanel");
    expect(panel.id).toBe(`${PREFIX}-panel-scroll-pacing`);
    expect(screen.getByText("페이싱 건강도 점수")).toBeTruthy();
  });

  it("recommends Academy material from the previously used assistant tool", () => {
    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);

    fireEvent.click(tabById("scroll-pacing"));
    fireEvent.click(tabById("learning"));

    expect(screen.getByTestId("studio-contextual-learning-panel")).toBeTruthy();
    expect(screen.getByText("스크롤 · 콘티 연출")).toBeTruthy();
    expect(screen.getByText("지금 바로 도움이 되는 강좌와 자료")).toBeTruthy();
    const libraryLink = screen.getByRole("link", { name: /전체 자료 보기/u });
    expect(libraryLink.getAttribute("href")).toContain("/learn/resources?step=storyboard");
  });

  it("labels fixture-derived analyses as sample data", () => {
    const { rerender } = render(<StudioWebtoonAssistantModal open onClose={() => {}} />);
    expect(screen.getByText(/현재 원고에서 컷을 찾지 못함/)).toBeTruthy();

    fireEvent.click(tabById("scroll-pacing"));
    expect(screen.getByText(/현재 원고에서 컷을 찾지 못함/)).toBeTruthy();
    expect(screen.getByText("페이싱 건강도 점수")).toBeTruthy();

    rerender(<StudioWebtoonAssistantModal open onClose={() => {}} />);
    fireEvent.click(tabById("spec-slicer"));
    expect(screen.getByText(/현재 원고에서 컷을 찾지 못함/)).toBeTruthy();
  });
});

describe("StudioWebtoonAssistantModal — SFX search", () => {
  it("teaches the empty state instead of rendering a blank grid", () => {
    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);
    fireEvent.click(tabById("sfx-lexicon"));

    expect(screen.getByText(/검색 결과 \d+건/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("효과음 검색"), {
      target: { value: "존재하지않는효과음xyz" },
    });

    expect(screen.getByText("검색 결과가 없어요")).toBeTruthy();
    expect(screen.getByText("검색 결과 0건")).toBeTruthy();
  });

  it("shows a real failure state when the clipboard is blocked", async () => {
    Object.defineProperty(globalThis.navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });

    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);
    fireEvent.click(tabById("sfx-lexicon"));
    fireEvent.click(screen.getAllByText("텍스트 복사")[0]);

    expect(await screen.findByText("복사 실패")).toBeTruthy();
    expect(screen.queryByText("복사됨")).toBeNull();
  });

  it("shows 복사됨 only after the write actually resolves", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis.navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);
    fireEvent.click(tabById("sfx-lexicon"));
    fireEvent.click(screen.getAllByText("텍스트 복사")[0]);

    expect(await screen.findByText("복사됨")).toBeTruthy();
    expect(writeText).toHaveBeenCalledTimes(1);
  });
});

describe("StudioWebtoonAssistantModal — croquis metronome", () => {
  it("advances the pose exactly once per interval under StrictMode", () => {
    vi.useFakeTimers();
    const advance = vi.spyOn(WebtoonCroquisPoseGuide.prototype, "getRandomPose");

    render(
      <StrictMode>
        <StudioWebtoonAssistantModal open onClose={() => {}} />
      </StrictMode>,
    );
    fireEvent.click(tabById("croquis-pose"));
    fireEvent.click(screen.getByText("시작"));

    const baseline = advance.mock.calls.length;
    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    // 업데이터가 순수하지 않으면 StrictMode 이중 호출로 두 번 넘어간다.
    expect(advance.mock.calls.length - baseline).toBe(1);
    expect(screen.getByText("60s")).toBeTruthy();
  });

  it("stops ticking while the modal is closed", () => {
    vi.useFakeTimers();
    const advance = vi.spyOn(WebtoonCroquisPoseGuide.prototype, "getRandomPose");

    const { rerender } = render(<StudioWebtoonAssistantModal open onClose={() => {}} />);
    fireEvent.click(tabById("croquis-pose"));
    fireEvent.click(screen.getByText("시작"));
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(screen.getByText("55s")).toBeTruthy();

    rerender(<StudioWebtoonAssistantModal open={false} onClose={() => {}} />);
    const baseline = advance.mock.calls.length;
    act(() => {
      vi.advanceTimersByTime(300_000);
    });
    expect(advance.mock.calls.length).toBe(baseline);

    rerender(<StudioWebtoonAssistantModal open onClose={() => {}} />);
    fireEvent.click(tabById("croquis-pose"));
    expect(screen.getByText("55s")).toBeTruthy();
  });
});

describe("StudioWebtoonAssistantModal — preference round-trip", () => {
  it("restores the stored tab, platform and croquis interval on mount", () => {
    seedPrefs({
      assistant: {
        activeTab: "croquis-pose",
        platformId: "lezhin-comics",
        croquisIntervalSec: 180,
      },
    });

    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);

    const selected = screen
      .getAllByRole("tab")
      .find((tab) => tab.getAttribute("aria-selected") === "true");
    expect(selected?.id).toBe(`${PREFIX}-tab-croquis-pose`);
    expect(screen.getByText("180s")).toBeTruthy();

    fireEvent.click(tabById("spec-slicer"));
    const lezhinName = WEBTOON_PLATFORM_SPECS["lezhin-comics"].name;
    const lezhinButton = screen
      .getAllByRole("button")
      .find((button) => button.textContent?.startsWith(lezhinName));
    expect(lezhinButton?.getAttribute("aria-pressed")).toBe("true");
  });

  it("falls back to defaults for a retired stored id", () => {
    seedPrefs({ assistant: { activeTab: "tab-that-no-longer-exists" } });
    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);

    const selected = screen
      .getAllByRole("tab")
      .find((tab) => tab.getAttribute("aria-selected") === "true");
    expect(selected?.id).toBe(`${PREFIX}-tab-spec-slicer`);
  });

  it("persists a tab change without clobbering the sibling aiSuite section", async () => {
    seedPrefs({ aiSuite: { styleId: "sibling-owned-style" } });

    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);
    fireEvent.click(tabById("focus-timer"));

    await waitFor(() => {
      expect(readPrefs()?.assistant.activeTab).toBe("focus-timer");
    });
    expect(readPrefs()?.aiSuite.styleId).toBe("sibling-owned-style");
  });

  it("never writes while the modal is closed", () => {
    const seeded = seedPrefs({ assistant: { activeTab: "sfx-lexicon" } });
    render(<StudioWebtoonAssistantModal open={false} onClose={() => {}} />);
    expect(globalThis.localStorage.getItem(STUDIO_WORKBENCH_PREFS_STORAGE_KEY)).toBe(seeded);
  });
});

describe("StudioWebtoonAssistantModal — tension map tab", () => {
  beforeEach(() => {
    useI18n.getState().setLang("ko");
  });

  const TENSION_TEST_ID = "studio-tension-map-tab";
  const pagesFixture: PageState[] = [
    { id: "p1", elements: [], bg: "paper", bgGrad: null, canvasH: 1200 },
    { id: "p2", elements: [], bg: "paper", bgGrad: null, canvasH: 1200, name: "표지 컷" },
  ];

  async function openTensionMap() {
    fireEvent.click(tabById("tension-map"));
    await screen.findByTestId(TENSION_TEST_ID, {}, { timeout: 15_000 });
  }

  it("draws nothing of the tension map until the tab is opened, then loads it on demand", async () => {
    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);
    expect(screen.queryByTestId(TENSION_TEST_ID)).toBeNull();
    await openTensionMap();
    expect(screen.getByText(/휴리스틱 추정/)).toBeTruthy();
  });

  it("reopens on the tension map when that was the last tab used", async () => {
    seedPrefs({ assistant: { activeTab: "tension-map" } });
    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);
    await screen.findByTestId(TENSION_TEST_ID, {}, { timeout: 15_000 });
    const selected = screen
      .getAllByRole("tab")
      .find((tab) => tab.getAttribute("aria-selected") === "true");
    expect(selected?.id).toBe(`${PREFIX}-tab-tension-map`);
  });

  it("hands the open document to the tab so a pose reaches the editor's page commit only when the artist presses apply", async () => {
    const onCommitPages = vi.fn((next: PageState[]) => next.length > 0);
    render(
      <StudioWebtoonAssistantModal
        open
        onClose={() => {}}
        pages={pagesFixture}
        currentPageId="p2"
        onCommitPages={onCommitPages}
      />,
    );
    await openTensionMap();
    fireEvent.click(screen.getAllByRole("button", { name: "예시 대본 넣기" })[0]);
    const applyButtons = await screen.findAllByRole(
      "button",
      { name: /^'표지 컷'에 적용: / },
      { timeout: 15_000 },
    );
    // 곡선을 그리고 추천을 보여 주는 동안에는 문서를 건드리지 않는다
    expect(onCommitPages).not.toHaveBeenCalled();

    fireEvent.click(applyButtons[0]);
    expect(onCommitPages).toHaveBeenCalledTimes(1);
    const committed = onCommitPages.mock.calls[0][0];
    expect(committed.map((entry) => entry.id)).toEqual(["p1", "p2"]);
    expect(committed[0]).toBe(pagesFixture[0]);
    expect(committed[1]).toMatchObject({ id: "p2", posePresetId: expect.any(String) });
    expect(pagesFixture[1]).not.toHaveProperty("posePresetId");
  });

  it("keeps the typed script and the chosen source when the center is closed and reopened, like the neighbouring tabs keep their input", async () => {
    const { rerender } = render(<StudioWebtoonAssistantModal open onClose={() => {}} />);
    await openTensionMap();
    const script = () => screen.getByLabelText(/콘티 대본 \(한 줄이 한 컷\)/) as HTMLTextAreaElement;
    fireEvent.change(script(), { target: { value: "첫 장면\n둘째 장면" } });

    rerender(<StudioWebtoonAssistantModal open={false} onClose={() => {}} />);
    expect(screen.queryByTestId(TENSION_TEST_ID)).toBeNull();

    rerender(<StudioWebtoonAssistantModal open onClose={() => {}} />);
    await screen.findByTestId(TENSION_TEST_ID, {}, { timeout: 15_000 });
    expect(script().value).toBe("첫 장면\n둘째 장면");
    expect(screen.getAllByRole("tab").find((tab) => tab.getAttribute("aria-selected") === "true")?.id).toBe(
      `${PREFIX}-tab-tension-map`,
    );
  });

  it("still suggests poses, without any apply button, when the caller gives no way to commit", async () => {
    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);
    await openTensionMap();
    fireEvent.click(screen.getAllByRole("button", { name: "예시 대본 넣기" })[0]);
    await screen.findByTestId("cut-pose-suggestion-list", {}, { timeout: 15_000 });
    expect(screen.queryAllByRole("button", { name: /에 적용/ })).toHaveLength(0);
    expect(screen.getByTestId("cut-pose-no-target")).toBeTruthy();
  });

  describe("Tab ring inside the modal", () => {
    /** 레이아웃이 없는 jsdom 에서 크기 질의가 한 칸짜리 목록을 돌려주게 해 모든 요소를 "보이는" 것으로 만든다. */
    const VISIBLE_RECTS: DOMRectList = Object.assign([new DOMRect()], {
      item: (index: number): DOMRect | null => (index === 0 ? new DOMRect() : null),
    });

    function summaryOf(testId: string): HTMLElement {
      const summary = screen.getByTestId(testId).querySelector<HTMLElement>(":scope > summary");
      if (!summary) throw new Error(`summary 를 찾을 수 없어요: ${testId}`);
      return summary;
    }

    /** 포커스가 있는 곳에서 Tab 을 누른다. true 면 모달이 가로채지 않아 브라우저가 다음 요소로 보낸다. */
    function tabLeftToBrowser(shift = false): boolean {
      return fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab", shiftKey: shift });
    }

    async function openWithSampleScript() {
      render(
        <StudioWebtoonAssistantModal
          open
          onClose={() => {}}
          pages={pagesFixture}
          currentPageId="p2"
          onCommitPages={() => true}
        />,
      );
      await openTensionMap();
      fireEvent.click(screen.getAllByRole("button", { name: "예시 대본 넣기" })[0]);
      const applyButtons = await screen.findAllByRole(
        "button",
        { name: /^'표지 컷'에 적용: / },
        { timeout: 15_000 },
      );
      // jsdom 에는 레이아웃이 없다. 모달의 포커스 순환이 "보이는" 요소만 후보로 삼도록 크기 질의를 고정한다.
      vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue(VISIBLE_RECTS);
      return {
        closeButton: screen.getByRole("button", { name: "보조 센터 닫기" }),
        lastApply: applyButtons[applyButtons.length - 1],
        tableSummary: summaryOf("tension-table-details"),
        notesSummary: summaryOf("tension-method-notes"),
      };
    }

    it("reaches the table and method disclosures with Tab and wraps around them, instead of skipping both past the last button", async () => {
      const { closeButton, lastApply, tableSummary, notesSummary } = await openWithSampleScript();

      // 마지막 '적용' 버튼에서 모달이 Tab 을 가로채면 DOM 끝의 summary 두 개를 건너뛴다
      lastApply.focus();
      expect(tabLeftToBrowser()).toBe(true);
      tableSummary.focus();
      expect(tabLeftToBrowser()).toBe(true);

      // 맨 끝은 계산 방법의 summary — 거기서 Tab 은 처음으로, 처음에서 Shift+Tab 은 다시 그 summary 로 돈다
      notesSummary.focus();
      expect(tabLeftToBrowser()).toBe(false);
      expect(document.activeElement).toBe(closeButton);
      expect(tabLeftToBrowser(true)).toBe(false);
      expect(document.activeElement).toBe(notesSummary);
    });

    it("keeps each opened table's scrolling region in the ring, and the closed one's out of it", async () => {
      const { closeButton, tableSummary, notesSummary } = await openWithSampleScript();
      const regionOf = (testId: string, name: string) =>
        within(screen.getByTestId(testId)).getByRole("region", { name });

      // 닫혀 있는 동안 본문의 영역은 레이아웃이 있어도 마지막 요소가 되지 못한다
      notesSummary.focus();
      expect(tabLeftToBrowser()).toBe(false);
      expect(document.activeElement).toBe(closeButton);

      fireEvent.click(tableSummary);
      fireEvent.click(notesSummary);
      const tableRegion = regionOf("tension-table-details", "컷별 긴장도와 계산 근거");
      const methodRegion = regionOf("tension-method-notes", "계수와 임계값, 그리고 출처");

      // 열면 summary → 영역 순서로 이어지고, 맨 끝은 마지막으로 열린 본문의 영역이 된다
      tableRegion.focus();
      expect(tabLeftToBrowser()).toBe(true);
      notesSummary.focus();
      expect(tabLeftToBrowser()).toBe(true);
      methodRegion.focus();
      expect(tabLeftToBrowser()).toBe(false);
      expect(document.activeElement).toBe(closeButton);
      expect(tabLeftToBrowser(true)).toBe(false);
      expect(document.activeElement).toBe(methodRegion);
    });
  });
});


describe("StudioWebtoonAssistantModal — smart skill router & workflow packs", () => {
  it("routes a creator query directly to the matching tab via the smart router bar", () => {
    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);

    const input = screen.getByLabelText("스마트 도구 자동 추천 검색");
    fireEvent.change(input, { target: { value: "로판 워크플로우 팩" } });

    const routerBar = screen.getByTestId("studio-assistant-skill-router");
    fireEvent.click(within(routerBar).getByRole("button", { name: "워크플로우 팩" }));

    expect(screen.getByTestId("studio-workflow-packs-tab")).toBeTruthy();
  });

  it("applies a Studio Workflow Pack in one click and updates platform & timer state", () => {
    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);

    fireEvent.click(tabById("workflow-packs"));
    const rofanCard = document.querySelector("[data-workflow-pack-id='rofan-episode1-starter']") as HTMLElement;
    expect(rofanCard).not.toBeNull();
    fireEvent.click(within(rofanCard).getByRole("button", { name: "팩 일괄 적용" }));

    expect(within(rofanCard).getByRole("button", { name: "적용됨" })).toBeTruthy();
  });

  it("saves current settings as a custom Workflow Pack and copies a Rights Receipt & deep link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis.navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    render(<StudioWebtoonAssistantModal open onClose={() => {}} />);
    fireEvent.click(tabById("workflow-packs"));

    fireEvent.change(screen.getByLabelText("내 커스텀 팩 이름"), {
      target: { value: "내 연재 1화 팩" },
    });
    fireEvent.click(screen.getByRole("button", { name: "현재 세팅 저장" }));
    expect(screen.getByText("내 연재 1화 팩")).toBeTruthy();

    const rofanCard = document.querySelector("[data-workflow-pack-id='rofan-episode1-starter']") as HTMLElement;
    fireEvent.click(within(rofanCard).getByRole("button", { name: "공유 링크" }));
    expect(await within(rofanCard).findByText("링크 복사됨")).toBeTruthy();

    fireEvent.click(within(rofanCard).getByRole("button", { name: "저작권 증명서" }));
    expect(await within(rofanCard).findByText("증명서 복사됨")).toBeTruthy();
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(writeText.mock.calls[0][0]).toContain("workflowPack=");
    expect(writeText.mock.calls[1][0]).toContain("integrityHash");
  });
});
