// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { createStudioInspectorTabA11y } from "../inspector/inspector-tab-a11y";
import { StudioInspectorNavigator } from "../inspector/StudioInspectorNavigator";
import { StudioDrawingClarityPaneMenu } from "./StudioDrawingClarityBarPaneMenu";
import { STUDIO_MANUAL_SAVE_ATTRIBUTE, isStudioManualSaveKey, useStudioManualSaveConfirm } from "./StudioDrawingClarityBarSaveConfirm";
import { STUDIO_STAGE_TRANSITION_ATTRIBUTE, runStudioStageTransition } from "./StudioDrawingClarityBarStageTransition";

const read = (path: string) => readFileSync(`apps/web/src/${path}`, "utf8");
const clarityCss = read("domains/creator/studio-cuttoon-editor/StudioDrawingClarity.css");
const menuCss = read("domains/creator/studio-cuttoon-editor/StudioDrawingClarityMenuPopover.css");
const lookCss = read("domains/creator/studio-cuttoon-editor/StudioDrawingClarityBarLook.css");
const jewelCss = read("domains/creator/studio-cuttoon-editor/StudioDrawingJewelChrome.css");
const documentCss = read("domains/creator/studio-cuttoon-editor/StudioDrawingDocument.css");
const routeCss = read("shared/styles/studio-route.css");

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute(STUDIO_STAGE_TRANSITION_ATTRIBUTE);
  document.documentElement.removeAttribute(STUDIO_MANUAL_SAVE_ATTRIBUTE);
  delete document.documentElement.dataset.inputModality;
  useI18n.setState({ lang: "ko" });
});

function stubMotion(reduced: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduced && query.includes("reduce"), media: query, addEventListener() {}, removeEventListener() {} }));
}

describe("에디터 크롬의 면 — 유리 없음·한 가지 단추 꼴", () => {
  it("머리 두 줄과 떠 있는 면은 불투명이고 blur가 없다", () => {
    expect(jewelCss).not.toMatch(/blur\(/u);
    expect(jewelCss).toContain(".studio-drawing-clarity-header:not(.studio-drawing-clarity-mobile-header) {\n    background: var(--color-panel);");
    expect(jewelCss).toContain("box-shadow: var(--elevation-2);");
    expect(jewelCss).not.toMatch(/oklch\(0\.\d+ 0\.\d+ \d+\)/u);
    expect(routeCss).not.toMatch(/backdrop-filter:\s*blur/u);
  });

  it("행1 단추(되돌리기·메뉴·찾기·레이어·함께·내보내기)는 반경 8px 면·선 하나로 같다", () => {
    expect(lookCss).toContain(":is(.studio-drawing-clarity-history button,.studio-drawing-menu-trigger,.studio-drawing-omnibox,.studio-drawing-clarity-compact-btn,.studio-drawing-clarity-save,.studio-drawing-clarity-share,.studio-drawing-clarity-export){\n  min-height:44px;height:44px;border:4px solid transparent;border-radius:12px;background-color:transparent;background-clip:padding-box;\n  box-shadow:inset 0 0 0 1px var(--color-line-strong)");
    // 묶음 상자를 걷어 단추가 두 겹으로 보이지 않게 한다.
    expect(lookCss).toContain(".studio-drawing-header-utility-cluster{height:44px;padding:0;gap:0;border:0;background:transparent;box-shadow:none}");
  });

  it("메뉴 팝오버의 최소 폭은 route-stage 규칙(min-width:0)보다 구체적이다", () => {
    expect(menuCss).toContain(".studio-drawing-row-popover.studio-drawing-menu-popover{min-width:min(232px,calc(100vw - 1.5rem));padding:6px}");
    expect(`${clarityCss}\n${menuCss}`).not.toMatch(/\n\.studio-drawing-menu-popover\{min-width:/u);
  });

  it("메뉴 서랍의 스타일은 소유 컴포넌트로 분리하고 공통 크롬에 다시 쌓지 않는다", () => {
    const barSource = read("domains/creator/studio-cuttoon-editor/StudioDrawingClarityBar.tsx");
    expect(barSource).toContain('import "./StudioDrawingClarity.css";\nimport "./StudioDrawingClarityMenuPopover.css";');
    expect(clarityCss).not.toMatch(/\.studio-(?:menu-switch|drawing-menu-quick|drawing-menu-popover)\b/u);
    expect(menuCss.split("\n").length).toBeLessThanOrEqual(58);
    expect(menuCss).toContain("min-height:44px");
    expect(menuCss).toContain("@media (forced-colors: active)");
    expect(menuCss).toContain("@media (prefers-reduced-motion:reduce)");
    expect(menuCss).toContain(":focus-visible");
  });

  it("레일·고정 도구의 선택 표시는 채움 한 겹이다", () => {
    expect(clarityCss).toContain(".studio-drawing-clarity-tools>[data-studio-rail-tool-id][aria-pressed=true]::before{content:none}");
    expect(clarityCss).not.toMatch(/aria-pressed=true\]::before\{\s*--studio-jewel-ink/u);
  });

  it("작업 시트 분류 카드에 색 띠가 없고, 도식은 강조색을 쓰지 않는다", () => {
    expect(clarityCss).not.toContain("--task-ink");
    expect(clarityCss).toContain(".studio-drawing-task-dialog{--studio-diagram-accent:var(--color-fg);--studio-diagram-soft:var(--color-control-fill)}");
  });
});

describe("에디터 안의 움직임", () => {
  it("단축키 안내는 사라질 때만 opacity 150ms, 팝오버·시트는 포인터로 열 때만 들어온다", () => {
    expect(lookCss).toContain(".studio-shortcut-notice-leaving{animation:studio-shortcut-notice-leave 150ms ease-out forwards}");
    expect(lookCss).toContain(".studio-drawing-row-popover{transform-origin:top left;animation:studio-row-popover-in 140ms cubic-bezier(.23,1,.32,1)}");
    expect(lookCss).toContain(':root[data-input-modality="keyboard"] .studio-drawing-row-popover{animation-duration:0s}');
    expect(documentCss).toContain("animation: studio-document-sheet-in 280ms cubic-bezier(0.32, 0.72, 0, 1);");
    expect(documentCss).toMatch(/:root\[data-input-modality="keyboard"\] \.studio-drawing-dialog[^{]+\{\s*animation-duration: 0s;\s*\}/u);
    expect(documentCss).toContain("transition: background-color 180ms ease-out, border-color 180ms ease-out;");
    expect(documentCss).toContain('html[data-studio-manual-save="armed"] .studio-drawing-save-dot[data-state="saved"] { animation: studio-save-dot-confirm 240ms');
  });

  it("입력 방식으로는 진입 길이만 바꾸고 이름은 떼지 않는다(연 뒤 입력이 바뀌어도 다시 재생하지 않는다)", () => {
    for (const css of [lookCss, documentCss]) {
      const modalityRules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].filter((match) => (match[1] ?? "").includes("data-input-modality"));
      expect(modalityRules.length).toBeGreaterThan(0);
      for (const rule of modalityRules) expect(rule[2], rule[1]?.trim()).not.toMatch(/(?:^|[;\s])animation(?:-name)?\s*:/u);
    }
  });

  it("공정 단계 전환은 바뀌는 패널에만 이름을 주고 뿌리는 움직이지 않는다", () => {
    expect(lookCss).toContain('html[data-studio-stage-transition="true"]::view-transition-group(root),');
    expect(lookCss).toContain("view-transition-name:studio-drawing-stage-pane");
  });

  it("키보드로 누르면 view transition 없이 바로 바꾼다", () => {
    stubMotion(false);
    const start = vi.fn((callback: () => void) => { callback(); return { finished: Promise.resolve() }; });
    const doc = Object.assign(document, { startViewTransition: start });
    const action = vi.fn();
    runStudioStageTransition(action, { detail: 0 }, doc);
    expect(action).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
    document.documentElement.dataset.inputModality = "keyboard";
    runStudioStageTransition(action, null, doc);
    expect(start).not.toHaveBeenCalled();
  });

  it("포인터로 누르면 전환 동안만 html 표시를 단다", async () => {
    stubMotion(false);
    let resolveFinished: () => void = () => {};
    const finished = new Promise<void>((resolve) => { resolveFinished = resolve; });
    const start = vi.fn((callback: () => void) => { callback(); return { finished }; });
    const doc = Object.assign(document, { startViewTransition: start });
    const action = vi.fn();
    runStudioStageTransition(action, { detail: 1 }, doc);
    expect(start).toHaveBeenCalledOnce();
    expect(action).toHaveBeenCalledOnce();
    expect(document.documentElement.getAttribute(STUDIO_STAGE_TRANSITION_ATTRIBUTE)).toBe("true");
    await act(async () => { resolveFinished(); await finished; });
    expect(document.documentElement.hasAttribute(STUDIO_STAGE_TRANSITION_ATTRIBUTE)).toBe(false);
  });

  it("움직임 줄이기면 포인터여도 바로 바꾼다", () => {
    stubMotion(true);
    const start = vi.fn();
    const action = vi.fn();
    runStudioStageTransition(action, { detail: 1 }, Object.assign(document, { startViewTransition: start }));
    expect(action).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
  });
});

function SaveConfirmHarness() {
  useStudioManualSaveConfirm();
  return <span className="studio-drawing-save-dot" data-state="saved" data-testid="dot" />;
}

describe("저장 확인", () => {
  it("직접 저장(⌘/Ctrl+S)을 누르고 점이 저장 중을 거쳐야만 확인 움직임을 건다", async () => {
    render(<SaveConfirmHarness />);
    const root = document.documentElement;
    expect(root.hasAttribute(STUDIO_MANUAL_SAVE_ATTRIBUTE)).toBe(false);
    fireEvent.keyDown(document, { key: "s", metaKey: true });
    expect(root.getAttribute(STUDIO_MANUAL_SAVE_ATTRIBUTE)).toBe("waiting");
    const dot = screen.getByTestId("dot");
    await act(async () => { dot.setAttribute("data-state", "saving"); await Promise.resolve(); });
    expect(root.getAttribute(STUDIO_MANUAL_SAVE_ATTRIBUTE)).toBe("armed");
    const end = new Event("animationend", { bubbles: true }) as Event & { animationName?: string };
    Object.defineProperty(end, "animationName", { value: "studio-save-dot-confirm" });
    fireEvent(dot, end);
    expect(root.hasAttribute(STUDIO_MANUAL_SAVE_ATTRIBUTE)).toBe(false);
  });

  it("다른 단축키·조합 중 입력은 직접 저장으로 보지 않는다", () => {
    const base = { metaKey: false, ctrlKey: true, altKey: false, shiftKey: false, isComposing: false };
    expect(isStudioManualSaveKey({ ...base, key: "s" })).toBe(true);
    expect(isStudioManualSaveKey({ ...base, key: "s", shiftKey: true })).toBe(false);
    expect(isStudioManualSaveKey({ ...base, key: "z" })).toBe(false);
    expect(isStudioManualSaveKey({ ...base, key: "s", isComposing: true })).toBe(false);
  });
});

const TAB_A11Y = createStudioInspectorTabA11y("look");
/** Look CSS에서 작업 패널 머리 줄·머리 ⋯에 display:none을 거는 선택자(문자열 고정이 아니라 실제 DOM에 맞춰 본다). */
const hiddenSelectors = [...lookCss.matchAll(/([^{}]+)\{display:none\}/gu)]
  .map((match) => (match[1] ?? "").replace(/\/\*[\s\S]*?\*\//gu, "").trim())
  .filter((selector) => /inspector-title-row|clarity-pane-more/u.test(selector));
const isHidden = (element: Element) => {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (hiddenSelectors.some((selector) => node?.matches(selector))) return true;
  }
  return false;
};

/** 실제 작업 패널 머리(손잡이 포함)를 clarity 패널 안에 붙인다. role=region은 데스크톱, dialog는 태블릿·폰 시트. */
function DockedInspector({ role }: { readonly role: "region" | "dialog" }) {
  return (
    <div className="studio-drawing-clarity-pane studio-drawing-clarity-pane--inspector">
      <header><StudioDrawingClarityPaneMenu paneLabel="레이어·속성" /></header>
      <section id="studio-inspector" role={role}>
        <StudioInspectorNavigator
          layout={{ primary: "layers", image: "quick", document: "canvas" }}
          tabA11y={TAB_A11Y} selectedType={null} selectionLabel={null} selectionCount={0} drawing
          layerCount={0} layersIntegrated={false} onChange={() => {}} onRequestClose={() => {}}
          mobileSheetHandle={<span data-studio-sheet-drag-handle="true">손잡이</span>}
        />
      </section>
    </div>
  );
}

describe("레이어·속성 머리의 ⋯", () => {
  it("데스크톱(패널에 붙은 작업 패널)에서는 손잡이가 DOM에 있어도 작업 패널 머리 줄을 숨기고 ⋯를 보인다", () => {
    expect(hiddenSelectors).toHaveLength(2);
    render(<DockedInspector role="region" />);
    const titleRow = document.querySelector('[data-studio-inspector-title-row="true"]');
    expect(document.querySelector("[data-studio-sheet-drag-handle]")).not.toBeNull();
    expect(titleRow).not.toBeNull();
    expect(isHidden(titleRow as Element)).toBe(true);
    expect(isHidden(screen.getByRole("button", { name: "레이어·속성 더보기" }))).toBe(false);
  });

  it("태블릿·폰 시트로 뜬 작업 패널은 자기 머리 줄을 보이고, 머리 ⋯는 그리지 않는다", () => {
    render(<DockedInspector role="dialog" />);
    expect(isHidden(document.querySelector('[data-studio-inspector-title-row="true"]') as Element)).toBe(false);
    expect(isHidden(screen.getByRole("button", { name: "레이어·속성 더보기" }))).toBe(true);
    // 숨겨진 채 눌려도 빈 메뉴를 열지 않는다.
    fireEvent.click(screen.getByRole("button", { name: "레이어·속성 더보기" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("⋯ › 작업 패널 구성은 구성 창의 첫 조작으로 초점을 옮기고, Esc로 닫으면 ⋯로 돌려준다", async () => {
    render(<DockedInspector role="region" />);
    const more = screen.getByRole("button", { name: "레이어·속성 더보기" });
    fireEvent.click(more);
    fireEvent.click(await screen.findByRole("menuitem", { name: "작업 패널 구성" }));
    const dialog = await screen.findByTestId("studio-inspector-panel-options");
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    expect(document.activeElement?.closest("fieldset")).not.toBeNull();
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("studio-inspector-panel-options")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(more));
  });

  it("숨긴 작업 패널 머리 단추를 같은 처리기로 누르고, 고정은 체크 상태로 보인다", async () => {
    const pin = vi.fn();
    const options = vi.fn();
    render(
      <div className="studio-drawing-clarity-pane">
        <header><StudioDrawingClarityPaneMenu paneLabel="레이어·속성" /></header>
        <div id="studio-inspector" role="region" aria-label="작업 패널" hidden>
          <button type="button" data-inspector-control-id="panel.chrome.pin" aria-pressed="true" onClick={pin}>고정</button>
          <button type="button" data-inspector-control-id="panel.chrome.options" onClick={options}>구성</button>
        </div>
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "레이어·속성 더보기" }));
    const menu = await screen.findByRole("menu", { name: "레이어·속성 더보기" });
    expect(menu.querySelectorAll('[role^="menuitem"]')).toHaveLength(2);
    const pinItem = screen.getByRole("menuitemcheckbox", { name: /지금 탭 고정/u });
    expect(pinItem.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(pinItem);
    expect(pin).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "레이어·속성 더보기" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "작업 패널 구성" }));
    expect(options).toHaveBeenCalledOnce();
  });

  it("영어 화면에서는 영어 이름을 쓴다", async () => {
    useI18n.setState({ lang: "en" });
    render(
      <div className="studio-drawing-clarity-pane">
        <StudioDrawingClarityPaneMenu paneLabel="Layers and properties" />
        <div id="studio-inspector" role="region" aria-label="Panel"><button type="button" hidden data-inspector-control-id="panel.chrome.options">x</button></div>
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "More for Layers and properties" }));
    expect(await screen.findByRole("menuitem", { name: "Panel layout" })).toBeTruthy();
  });
});
