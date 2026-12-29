// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { scanFloodRegionMask } from "../workspace/flood-fill";
import {
  attachStudioWasmDrawingToolsFromBytes,
  resetStudioWasmDrawingToolsBridge,
} from "../wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge";
import { StudioIntuitiveWorkflowBar } from "./StudioIntuitiveWorkflowBar";
import { StudioProjectLibraryPage } from "./StudioProjectLibraryPage";

const MEM64_PATH = resolve(
  process.cwd(),
  "apps/web/public/wasm/studio-wasm64-extended-suite-memory64.wasm",
);
const WASM32_PATH = resolve(
  process.cwd(),
  "apps/web/public/wasm/studio-wasm64-extended-suite.wasm",
);

const barSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/creator/studio-shell/StudioIntuitiveWorkflowBar.tsx"),
  "utf8",
);

function renderBar(defaultLens?: "beginner" | "fast" | "pro") {
  return render(
    <MemoryRouter initialEntries={["/studio"]}>
      <StudioIntuitiveWorkflowBar defaultLens={defaultLens} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  resetStudioWasmDrawingToolsBridge();
  vi.restoreAllMocks();
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

describe("StudioIntuitiveWorkflowBar", () => {
  it("starts in beginner lens with progressive disclosure (3 tools + 1-click expand to all 5)", () => {
    const { container } = renderBar();
    const section = screen.getByRole("region", { name: "어떤 도구가 필요하세요?" });
    expect(section.getAttribute("data-workflow-lens")).toBe("beginner");

    expect(within(section).getByRole("list", { name: "제작 순서" }).children).toHaveLength(7);
    expect(section.textContent).not.toMatch(/분 쉬운 웹툰|무료 AI|한도 걱정 없이|단계 바로 추천/u);
    expect(section.querySelector("[data-studio-wasm-telemetry-chip]")?.closest("details")?.open).toBe(false);
    const lensGroup = within(section).getByRole("group", { name: "제작 숙련도 보기" });
    expect(within(lensGroup).getByRole("button", { name: "처음 시작" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(lensGroup).getByRole("button", { name: "빠른 제작" }).getAttribute("aria-pressed")).toBe("false");
    expect(within(lensGroup).getByRole("button", { name: "전문가" }).getAttribute("aria-pressed")).toBe("false");

    const ribbon = within(section).getByRole("list", { name: "작업 도구" });
    expect(ribbon.querySelectorAll("[data-workflow-stage]")).toHaveLength(3);

    const expandToggle = container.querySelector<HTMLButtonElement>('[data-workflow-expand-toggle="true"]');
    expect(expandToggle).not.toBeNull();
    expect(expandToggle?.getAttribute("aria-expanded")).toBe("false");
    expect(expandToggle?.textContent).toContain("도구 2개 더 보기");

    fireEvent.click(expandToggle!);
    expect(expandToggle?.getAttribute("aria-expanded")).toBe("true");
    expect(ribbon.querySelectorAll("[data-workflow-stage]")).toHaveLength(5);

    fireEvent.click(expandToggle!);
    expect(expandToggle?.getAttribute("aria-expanded")).toBe("false");
    expect(ribbon.querySelectorAll("[data-workflow-stage]")).toHaveLength(3);
  });

  it("reorders priorities for fast lens and expands all 5 stages immediately for pro lens", () => {
    const { container } = renderBar();
    const ribbon = screen.getByRole("list", { name: "작업 도구" });

    fireEvent.click(screen.getByRole("button", { name: "빠른 제작" }));
    const fastStages = [...ribbon.querySelectorAll<HTMLElement>("[data-workflow-stage]")].map(
      (el) => el.getAttribute("data-workflow-stage"),
    );
    expect(fastStages).toEqual(["free-ai-runtime", "character-poser", "easy-comic"]);

    fireEvent.click(screen.getByRole("button", { name: "전문가" }));
    const proStages = [...ribbon.querySelectorAll<HTMLElement>("[data-workflow-stage]")].map(
      (el) => el.getAttribute("data-workflow-stage"),
    );
    expect(proStages).toEqual([
      "easy-comic",
      "character-poser",
      "free-ai-runtime",
      "reader-growth",
      "promo-motion",
    ]);
    expect(container.querySelector('[data-workflow-expand-toggle="true"]')).toBeNull();

    // 모든 6개 정본 라우트가 1클릭 링크로 노출된다.
    expect(container.querySelector('[data-workflow-launch="easy-comic"]')?.getAttribute("href")).toBe("/studio/easy-comic");
    expect(container.querySelector('[data-workflow-launch="character-poser"]')?.getAttribute("href")).toBe("/studio/poser");
    expect(container.querySelector('[data-workflow-launch="free-ai-runtime"]')?.getAttribute("href")).toBe("/studio/ai-lab");
    expect(container.querySelector('[data-workflow-launch="reader-growth"]')?.getAttribute("href")).toBe("/studio/growth");
    expect(container.querySelector('[data-workflow-launch="promo-motion"]')?.getAttribute("href")).toBe("/showcase/promo");
    expect(container.querySelector('[data-workflow-secondary-launch="promo-motion"]')?.getAttribute("href")).toBe("/studio/motion-webtoon");
  });

  it("filters and highlights the exact 1-click destination via quick-intent chips and plain-Korean typing", () => {
    const { container } = renderBar("beginner");

    // 초보자 접힘 상태에서도 '예고편·더빙' 칩을 누르면 해당 도구가 바로 최상단 추천으로 열린다.
    const promoChip = screen.getByRole("button", { name: "예고편·더빙" });
    fireEvent.click(promoChip);
    expect(promoChip.getAttribute("aria-pressed")).toBe("true");
    const topMatch = container.querySelector('[data-workflow-top-match="promo-motion"]');
    expect(topMatch).not.toBeNull();
    expect(container.querySelector('[data-workflow-top-match-link="true"]')?.getAttribute("href")).toBe("/showcase/promo");
    expect(container.querySelector('[data-workflow-secondary-launch="promo-motion"]')?.getAttribute("href")).toBe("/studio/motion-webtoon");

    // 같은 칩을 다시 누르면 필터가 해제된다.
    fireEvent.click(promoChip);
    expect(promoChip.getAttribute("aria-pressed")).toBe("false");
    expect(container.querySelector("[data-workflow-top-match]")).toBeNull();

    // 평어 타이핑: 말풍선 -> 쉬운 웹툰, 포즈 잡기 -> 포즈 스튜디오, 무료 AI -> AI 작업실
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "지금 하고 싶은 일 찾기" });
    fireEvent.change(input, { target: { value: "말풍선" } });
    expect(container.querySelector('[data-workflow-top-match="easy-comic"]')).not.toBeNull();
    expect(container.querySelector('[data-workflow-top-match-link="true"]')?.getAttribute("href")).toBe("/studio/easy-comic");

    fireEvent.change(input, { target: { value: "포즈 잡기" } });
    expect(container.querySelector('[data-workflow-top-match="character-poser"]')).not.toBeNull();
    expect(container.querySelector('[data-workflow-top-match-link="true"]')?.getAttribute("href")).toBe("/studio/poser");

    fireEvent.change(input, { target: { value: "무료 AI" } });
    expect(container.querySelector('[data-workflow-top-match="free-ai-runtime"]')).not.toBeNull();
    expect(container.querySelector('[data-workflow-top-match-link="true"]')?.getAttribute("href")).toBe("/studio/ai-lab");

    // IME 조합 중 Escape는 무시하고, 일반 Escape는 검색어를 지운다.
    fireEvent.keyDown(input, { key: "Escape", isComposing: true });
    expect(input.value).toBe("무료 AI");
    fireEvent.keyDown(input, { key: "Escape", isComposing: false });
    expect(input.value).toBe("");
  });

  it("작화에서 검수로 이어지는 기존 제작 순서와 도구 추천 순위를 구분한다", () => {
    renderBar("fast");
    const steps = screen.getByRole("list", { name: "제작 순서" });
    const current = within(steps).getByRole("link", { current: "step" });
    expect(current.getAttribute("data-handoff-stage-link")).toBe("main-studio");
    const next = current.closest("li")?.nextElementSibling?.querySelector("a");
    expect(next?.getAttribute("data-handoff-stage-link")).toBe("team-review");
    expect(next?.getAttribute("href")).toBe(screen.getByRole("link", { name: /다음은 검수/u }).getAttribute("href"));
    fireEvent.click(screen.getByRole("button", { name: "포즈 잡기" }));
    expect(within(steps).getByRole("link", { current: "step" })).toBe(current);
    expect(screen.getByRole("list", { name: "작업 도구" }).querySelector("[aria-current]")).toBeNull();
  });

  it("추천 그림과 이름이 하나의 링크를 이루고 결과 개수와 사용 팁을 함께 알린다", () => {
    renderBar();
    const search = screen.getByRole("search");
    const input = within(search).getByRole("textbox");
    fireEvent.change(input, { target: { value: "말풍선" } });
    const results = within(search).getByRole("list", { name: "작업 도구" });
    const link = within(results).getByRole("link", { name: /쉬운 웹툰.*추천/u });
    expect(search.querySelectorAll('a[href="/studio/easy-comic"]')).toHaveLength(1);
    expect(link.querySelector('[data-studio-tool-art="storyboard"]')?.getAttribute("aria-hidden")).toBe("true");
    expect(link.querySelector("button, summary, a")).toBeNull();
    expect(link.getAttribute("data-workflow-top-match-link")).toBe("true");
    expect(document.getElementById(input.getAttribute("aria-controls") ?? "")?.contains(results)).toBe(true);
    expect(search.querySelector('[aria-live="polite"]')?.textContent).toContain(`검색 결과 ${results.children.length}개`);
    const tip = results.querySelector("summary");
    expect(tip?.textContent).toContain("쉬운 웹툰");
    expect(link.contains(tip)).toBe(false);
  });

  it("검색에서 아래 화살표로 추천에 이동하고 Esc와 지우기는 입력란에 초점을 돌린다", () => {
    renderBar();
    const input = screen.getByRole<HTMLInputElement>("textbox");
    input.focus();
    fireEvent.change(input, { target: { value: "포즈" } });
    fireEvent.keyDown(input, { key: "ArrowDown", isComposing: true });
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    const link = screen.getByRole("link", { name: /3D 포즈.*추천/u });
    expect(document.activeElement).toBe(link);
    fireEvent.keyDown(link, { key: "Escape" });
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("");
    fireEvent.change(input, { target: { value: "포즈" } });
    const clear = screen.getByRole("button", { name: "제작 목표 검색어 지우기" });
    clear.focus();
    fireEvent.click(clear);
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
  });

  it("검색 중 Enter는 첫 결과만 열고 한글 조합·수정 키·빈 검색에는 반응하지 않는다", () => {
    renderBar();
    const input = screen.getByRole("textbox");
    const launch = vi.spyOn(HTMLElement.prototype, "click").mockImplementation(() => undefined);
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.change(input, { target: { value: "없는제작의도999" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.change(input, { target: { value: "예고편" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    expect(launch).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(launch).toHaveBeenCalledTimes(1);
    expect(launch.mock.contexts[0]).toBe(screen.getByRole("link", { name: /예고편과 더빙.*추천/u }));
  });

  it("shows a clean recovery reset button when an intent query matches no stage", () => {
    const { container } = renderBar();
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "지금 하고 싶은 일 찾기" });
    fireEvent.change(input, { target: { value: "없는제작의도999" } });

    expect(container.querySelector('[data-workflow-empty-intent="true"]')).not.toBeNull();
    expect(screen.getByText("검색 결과 0개")).toBeTruthy();
    const reset = screen.getByRole("button", { name: "도구 모두 보기" });
    reset.focus();
    fireEvent.click(reset);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("");
    expect(container.querySelector('[data-workflow-empty-intent="true"]')).toBeNull();
    expect(container.querySelectorAll("[data-workflow-stage]")).toHaveLength(5);
  });

  it("never writes to localStorage during any lens, chip, input, or disclosure interaction", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const removeItemSpy = vi.spyOn(Storage.prototype, "removeItem");

    renderBar();
    fireEvent.click(screen.getByRole("button", { name: "빠른 제작" }));
    fireEvent.click(screen.getByRole("button", { name: "전문가" }));
    fireEvent.click(screen.getByRole("button", { name: "처음 시작" }));
    fireEvent.click(screen.getByRole("button", { name: "포즈 잡기" }));
    const input = screen.getByRole("textbox", { name: "지금 하고 싶은 일 찾기" });
    fireEvent.change(input, { target: { value: "예고편" } });
    fireEvent.keyDown(input, { key: "Escape" });

    expect(setItemSpy).not.toHaveBeenCalled();
    expect(removeItemSpy).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
  });

  it("renders clean English copy with zero stray Korean characters when locale is en", () => {
    useI18n.setState({ lang: "en" });
    const { container } = renderBar("pro");
    expect(screen.getByRole("heading", { name: "Find a tool" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "AI tools" }));
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("AI tools");
    expect(container.querySelector("[data-workflow-top-match]")?.getAttribute("data-workflow-top-match")).toBe("free-ai-runtime");
    expect(container.textContent ?? "").not.toMatch(/[가-힣]/u);
  });

  it("enforces Calm Atelier & unslop ergonomics (min-h-11, keep-all, tabular-nums, zero raw colors or Sparkles)", () => {
    expect(barSource).toContain("[word-break:keep-all]");
    expect(barSource).toContain("tabular-nums");
    expect(barSource).toContain("min-h-11");
    expect(barSource).toContain("atelier-surface-card");
    expect(barSource).toContain("ink-frame");
    expect(barSource).toContain("fx-swipe-snap-rail");
    expect(barSource).toContain('data-ink="panel"');
    expect(barSource).toContain("/images/section-studio-lobby.webp");
    expect(barSource).not.toContain("<Sparkles");
    expect(barSource).not.toContain('role="status"');
    expect(barSource).not.toMatch(/\btransition-all\b|\bhover:scale-|\banimate-pulse\b|\bfont-black\b/u);
    expect(barSource).not.toMatch(
      /\b(?:bg|text|border|ring|from|to|via|shadow|accent)-(?:white|black|slate|amber|rose|sky|emerald|violet|fuchsia|red|green|blue|yellow|orange|indigo|purple|pink|cyan|teal|zinc|gray|neutral)(?:-[0-9]{2,3})?(?:\/[0-9]+)?|\b(?:bg|text|border)-\[#[0-9a-fA-F]{3,8}\]/u,
    );
  });

  it("제작 순서 도식은 테마 색을 따르고 강제 색상과 모션 감소를 지원한다", () => {
    const css = readFileSync(resolve(process.cwd(), "apps/web/src/domains/creator/studio-shell/studio-intuitive-workflow.css"), "utf8");
    expect(css).toContain('@container webtoon-route');
    expect(css).toContain('[aria-current="step"] .webtoon-route__arrow');
    expect(css).toContain('var(--color-on-accent)');
    expect(css).toContain('@media (forced-colors: active)');
    expect(css).not.toMatch(/#[a-f0-9]{3,8}\b|(?:rgb|hsl|oklch)a?\(/iu);
    const [base, animated] = css.split("@media (prefers-reduced-motion: no-preference)");
    expect(base).not.toMatch(/\b(?:transition|animation):/u);
    expect(animated).toContain("transition: background-color");
  });

  it("renders the studio lobby preview thumbnail with explicit dimensions and onError safe fallback", () => {
    const { container } = renderBar("beginner");
    const section = screen.getByRole("region", { name: "어떤 도구가 필요하세요?" });
    expect(section.className).toContain("atelier-surface-card");
    expect(section.getAttribute("data-ink")).toBe("panel");

    const img = container.querySelector<HTMLImageElement>('img[src="/images/section-studio-lobby.webp"]');
    expect(img).not.toBeNull();
    expect(img?.getAttribute("width")).toBe("160");
    expect(img?.getAttribute("height")).toBe("90");
    expect(img?.getAttribute("decoding")).toBe("async");

    fireEvent.error(img!);
    expect(img?.style.display).toBe("none");
  });

  it("원고를 먼저 보여 주고 제작 도구는 요청할 때 펼치며 보관함에서는 표시하지 않는다", async () => {
    const activeView = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioProjectLibraryPage />
      </MemoryRouter>,
    );
    expect(activeView.container.querySelector('[data-studio-intuitive-workflow-bar="true"]')).toBeNull();
    const drawer = activeView.container.querySelector<HTMLDetailsElement>('[data-studio-library-workflow-drawer="true"]');
    const projects = activeView.container.querySelector('[data-studio-project-grid="active"]');
    expect(drawer?.open).toBe(false);
    if (!drawer || !projects) throw new Error("원고 목록과 제작 도구 서랍이 필요합니다.");
    expect(projects.compareDocumentPosition(drawer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const specialtyLaunch = activeView.container.querySelector('[data-studio-specialty-quick-launch="true"]');
    if (!specialtyLaunch) throw new Error("전문 작업실의 진입점이 필요합니다.");
    expect(projects.compareDocumentPosition(specialtyLaunch) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByText("제작 순서와 도구 찾기"));
    const bar = await screen.findByRole("region", { name: "어떤 도구가 필요하세요?" });
    expect(within(bar).getByRole("button", { name: "처음 시작" })).toBeTruthy();
    expect(within(bar as HTMLElement).getByRole("button", { name: "빠른 제작" })).toBeTruthy();
    expect(within(bar as HTMLElement).getByRole("button", { name: "전문가" })).toBeTruthy();
    activeView.unmount();

    const archiveView = render(
      <MemoryRouter initialEntries={["/studio?view=archived"]}>
        <StudioProjectLibraryPage />
      </MemoryRouter>,
    );
    expect(archiveView.container.querySelector('[data-studio-intuitive-workflow-bar="true"]')).toBeNull();
  });

  it("displays Rust WASM64 64-bit / WASM32 / warming state chip and tabular-nums exec count from live telemetry", async () => {
    const { container } = renderBar();
    const chip = container.querySelector('[data-studio-wasm-telemetry-chip="true"]');
    expect(chip).not.toBeNull();
    expect(chip?.className).toContain("min-h-11");
    expect(chip?.className).toContain("[word-break:keep-all]");
    expect(chip?.textContent).toContain("엔진 예열 중");
    expect(chip?.textContent).toContain("0회");

    await act(async () => {
      await attachStudioWasmDrawingToolsFromBytes(new Uint8Array(readFileSync(MEM64_PATH)));
    });
    expect(chip?.getAttribute("data-wasm-memory64")).toBe("true");
    expect(chip?.getAttribute("data-wasm-address-bits")).toBe("64");
    expect(chip?.textContent).toContain("대용량 고속 엔진 켜짐");

    await act(async () => {
      const sample = new Uint8ClampedArray(4 * 4 * 4).fill(200);
      scanFloodRegionMask(sample, 4, 4, 1, 1, 10);
    });
    expect(container.querySelector("[data-studio-wasm-exec-count]")?.getAttribute("data-studio-wasm-exec-count")).toBe("1");
    expect(chip?.textContent).toContain("1회");

    await act(async () => {
      await attachStudioWasmDrawingToolsFromBytes(new Uint8Array(readFileSync(WASM32_PATH)));
    });
    expect(chip?.getAttribute("data-wasm-memory64")).toBe("false");
    expect(chip?.textContent).toContain("고속 엔진 켜짐");

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(chip?.textContent).toContain("Fast Engine Active");
    expect(container.textContent ?? "").not.toMatch(/[가-힣]/u);
  });
});
