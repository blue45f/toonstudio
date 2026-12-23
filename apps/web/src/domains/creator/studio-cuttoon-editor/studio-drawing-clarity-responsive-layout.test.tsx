// @vitest-environment jsdom

import fs from "node:fs";
import path from "node:path";

import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useIsTablet } from "@/shared/hooks/use-media-query";
import {
  broadcastStudioExclusiveSurfaceOpen,
  subscribeStudioExclusiveSurfaceOpen,
} from "./StudioDrawingClarityContext";

const clarityCss = fs.readFileSync(
  path.resolve(__dirname, "StudioDrawingClarity.css"),
  "utf8",
);
const mobileCss = fs.readFileSync(
  path.resolve(__dirname, "StudioDrawingMobileWorkspace.css"),
  "utf8",
);
const tabletCss = fs.existsSync(path.resolve(__dirname, "StudioDrawingClarityTablet.css"))
  ? fs.readFileSync(path.resolve(__dirname, "StudioDrawingClarityTablet.css"), "utf8")
  : "";
const viewSrc = fs.readFileSync(path.resolve(__dirname, "StudioCuttoonEditorView.tsx"), "utf8");
const canvasViewportSrc = fs.readFileSync(
  path.resolve(__dirname, "../canvas/StudioCanvasViewport.tsx"),
  "utf8",
);

afterEach(() => {
  vi.restoreAllMocks();
});

/** 저장 실패·저장 공간·GPU·실행 취소 알림이 함께 쓰는 자리. */
describe("열린 레이어 패널이 상태 알림을 가리지 않는다", () => {
  const rules = [...clarityCss.replace(/\/\*[\s\S]*?\*\//gu, "").matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
    .map(([, selector = "", body = ""]) => ({ selector, body }));

  it.each(["right", "left"])("패널이 %s에 있으면 알림은 그만큼 안쪽에 뜬다", (side) => {
    const rule = rules.find(({ selector }) => selector.includes(`[data-studio-inspector-dock=${side}]`)
      && selector.includes("[data-studio-reliability-status-rail]"));
    expect(rule?.selector).toContain("[data-studio-drawing-clarity-panel=layers]");
    // 휴대전화에서는 패널이 시트로 열려 캔버스 옆자리를 차지하지 않는다.
    expect(rule?.selector).toContain(":not([data-studio-drawing-clarity-mobile=true])");
    expect(rule?.body.trim()).toBe(`${side}:var(--studio-drawing-inspector-width)`);
  });
});

describe("useIsTablet media query hook", () => {
  it("matches only real 768px..1023px tablet ranges and rejects blanket matchMedia mocks", () => {
    const stubMatchMedia = (map: Record<string, boolean>) => {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: vi.fn((query: string) => ({
          matches: map[query] ?? false,
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      });
    };

    stubMatchMedia({
      "(min-width: 768px)": true,
      "(max-width: 1023px)": true,
      "(max-width: 767px)": false,
    });
    expect(renderHook(() => useIsTablet()).result.current).toBe(true);

    stubMatchMedia({
      "(min-width: 768px)": true,
      "(max-width: 1023px)": true,
      "(max-width: 767px)": true,
    });
    expect(renderHook(() => useIsTablet()).result.current).toBe(false);

    stubMatchMedia({
      "(min-width: 768px)": false,
      "(max-width: 1023px)": true,
      "(max-width: 767px)": true,
    });
    expect(renderHook(() => useIsTablet()).result.current).toBe(false);

    stubMatchMedia({
      "(min-width: 768px)": true,
      "(max-width: 1023px)": true,
      "(max-width: 767px)": false,
      "(max-height: 599px)": true,
    });
    expect(renderHook(() => useIsTablet()).result.current).toBe(false);
  });
});

describe("exclusive panel mutex and responsive layout rules", () => {
  it("notifies open surfaces to close other exclusive panels via broadcastStudioExclusiveSurfaceOpen", () => {
    const seen: string[] = [];
    const unsubscribe = subscribeStudioExclusiveSurfaceOpen((owner) => {
      seen.push(owner);
    });
    act(() => {
      broadcastStudioExclusiveSurfaceOpen("brush-studio");
      broadcastStudioExclusiveSurfaceOpen("clarity-panel");
    });
    unsubscribe();
    expect(seen).toEqual(["brush-studio", "clarity-panel"]);
  });

  it("keeps desktop context strip static and reserves right space so 집중, 되돌리기, and 왼손잡이 토글 do not overlap", () => {
    expect(clarityCss).toContain(".studio-drawing-clarity-context-row:not(.studio-drawing-clarity-mobile-context){");
    expect(clarityCss).toContain("position:static;");
    expect(clarityCss).not.toMatch(/@media\s*\(\s*max-width:\s*1480px\s*\)\s*\{[^}]*\[data-studio-handedness-toggle="true"\]/);
    expect(clarityCss).toContain('[data-studio-shell-floating-target="offline-readiness"]');
    expect(clarityCss).toContain("bottom:auto;");
  });

  it("오류 알림에 세로 공간을 확보해 도구와 레이어 버튼을 가리지 않는다", () => {
    expect(clarityCss).toMatch(
      /#studio-app-shell\[data-studio-drawing-clarity=true\] \[data-studio-global-status-messages\]:has\(> \[role=alert\]\)\s*\{\s*position:\s*static;/u,
    );
  });

  it("hides floating pills on open mobile/brush sheets, suppresses touch keyboard hints, and removes padding-bottom 1px clamp", () => {
    expect(mobileCss).toContain('[data-studio-mobile-sheet="true"]:not([hidden]):not([aria-hidden="true"])');
    expect(mobileCss).toContain('[data-studio-brush-library="true"][role="dialog"]');
    expect(mobileCss).toContain('[data-studio-brush-studio-dialog="true"]');
    expect(clarityCss).toContain("@media (pointer: coarse), (hover: none), (max-width: 1023px)");
    expect(clarityCss).toContain("[data-studio-layer-keyboard-help=\"true\"]");
    expect(mobileCss).not.toContain("padding-bottom: max(1px");
  });

  it("태블릿 셸 속성은 공용 useIsTablet이 아니라 clarity 전용 판정으로 켜고, 태블릿 CSS를 함께 싣는다", () => {
    // 1024~1366 굵은 포인터(아이패드 가로)에서도 태블릿 셸이어야 하므로 768~1023만 아는 useIsTablet으로 켜면 안 된다.
    expect(viewSrc).toContain('data-studio-drawing-clarity-tablet={clarityTablet ? "true" : undefined}');
    expect(viewSrc).not.toMatch(/data-studio-drawing-clarity-tablet=\{[^}]*isTablet/);
    expect(viewSrc).toContain("useStudioClarityTabletShell()");
    expect(viewSrc).toContain('import "./StudioDrawingClarityTablet.css";');
    // 폰 셸 판정(768 미만)은 그대로 공용 훅을 쓴다.
    expect(viewSrc).toContain("const clarityMobileChrome = Boolean(clarity?.active && isMobile && !isTablet);");
  });

  it("캔버스만 보기는 폭과 상관없이 떠 있는 묶음을 걷고(저장은 실패·오프라인만), 태블릿 쉬는 화면에는 기기 안내 알약이 없다", () => {
    // 폰 전용이던 숨김 규칙과 같은 뜻을 데스크톱·태블릿 가로에도 준다(미디어 조건 없는 규칙).
    const ruleStart = tabletCss.indexOf("html[data-studio-canvas-only=true] :is(");
    const canvasOnlyRule = ruleStart < 0 ? "" : tabletCss.slice(ruleStart, tabletCss.indexOf("){display:none}", ruleStart) + 15);
    expect(canvasOnlyRule).not.toBe("");
    for (const target of [
      '[data-studio-shell-floating-target="document-tools"]',
      '[data-studio-endurance-guard][data-endurance-status="healthy"]',
      '[data-studio-shell-view-options="true"]:not(:has([aria-expanded="true"]))',
      '[data-studio-mobile-full-edit-notice][data-studio-mobile-notice-compact="true"]',
      '[data-studio-draft-save-phase="local-only"]',
      '[data-studio-draft-save-phase="saved"]',
    ]) expect(canvasOnlyRule).toContain(target);
    for (const keep of ["offline", "server-risk", "local-risk", "blocked", "load-risk"]) {
      expect(canvasOnlyRule).not.toContain(`[data-studio-draft-save-phase="${keep}"]`);
    }
    expect(tabletCss).toContain('html[data-studio-canvas-only=true] [data-studio-selection-command-reserve="true"]{visibility:hidden}');
    expect(tabletCss).toContain('html:has(#studio-app-shell[data-studio-drawing-clarity-tablet=true]) [data-studio-mobile-full-edit-notice][data-studio-mobile-notice-compact="true"]{display:none}');
  });

  it.each([["quiet", true], ["ok", true], ["degraded", false], ["failed", false]] as const)("캔버스만 보기에서 저장·GPU 상태 점은 이상이 있으면 남긴다(%s)", (tone, hidden) => {
    const start = tabletCss.indexOf("html[data-studio-canvas-only=true] :is(");
    const selector = tabletCss.slice(start, tabletCss.indexOf("{display:none}", start));
    document.documentElement.setAttribute("data-studio-canvas-only", "true");
    document.body.innerHTML = `<div data-studio-reliability-status-rail="true" data-studio-reliability-tone="${tone}"><button data-studio-reliability-chip aria-expanded="false"><span></span></button></div>`;
    try {
      expect(document.querySelector("[data-studio-reliability-chip]")?.matches(selector)).toBe(hidden);
    } finally {
      document.body.replaceChildren();
      document.documentElement.removeAttribute("data-studio-canvas-only");
    }
  });

  it("태블릿에서 캔버스만 보기로 시작해도 펜 질문을 붙인다(셸 속성이 아니라 태블릿 셸 판정으로 마운트)", () => {
    // 캔버스만 보기에서는 clarity.active가 꺼져 data-studio-drawing-clarity-tablet이 빠진다. 펜 질문이 그 값에 묶이면 묻지 못했다.
    expect(viewSrc).toContain("const clarityPenPromptMounted = Boolean(clarity?.available && tabletShell);");
    expect(viewSrc).toMatch(/\{clarityPenPromptMounted \? <Suspense fallback=\{null\}><StudioDrawingTabletPenPrompt /u);
    expect(viewSrc).not.toMatch(/\{clarityTablet \? <Suspense fallback=\{null\}><StudioDrawingTabletPenPrompt /u);
  });

  it("태블릿 옆 칸의 페이지·작업 패널은 폰 시트 모양(화면 아래 고정·화면 밖으로 밀림)을 벗고 칸 안에 붙는다", () => {
    const [, targets, docked] = /@media \(max-width: 1023px\) \{\s*:is\(([^{]+)\) \{([^}]+)\}/u.exec(tabletCss) ?? [];
    // 폰 시트에는 닿지 않도록 두 규칙 모두 옆 칸 클래스 안에서만 켠다.
    expect(targets).toBe('.studio-drawing-clarity-pane--pages [data-studio-sheet-id="pages"], .studio-drawing-clarity-pane--inspector [data-studio-sheet-id="props"]');
    for (const declaration of ["position:static", "translate:none", "max-height:none", "border-radius:0", "box-shadow:none", "transition:none"]) {
      expect(docked).toContain(`${declaration};`);
    }
    // 1024px 미만에는 폭 조절 손잡이가 없어, 저장된 데스크톱 폭을 따르면 칸 한쪽이 비고 넓힐 방법도 없다.
    const [, inspector] = /#studio-app-shell \.studio-drawing-clarity-pane--inspector #studio-inspector \{([^}]+)\}/u.exec(tabletCss) ?? [];
    expect(inspector).toContain("width:100%!important;");
    expect(inspector).toContain("max-width:none!important;");
  });

  it("태블릿 셸은 44px 조작을 지키고, 이상 없는 세션 진단·혼자일 때의 '함께 작업' 칩을 캔버스 위에 띄우지 않는다", () => {
    expect(tabletCss).toMatch(/\[data-studio-drawing-clarity-tablet=true\] :is\(\.studio-drawing-clarity-header,\.studio-drawing-clarity-context-row,\.studio-drawing-clarity-rail\) :is\(button,\[role=button\],summary,select\)\{\s*min-height:44px;\s*min-width:44px;/u);
    expect(tabletCss).toContain("[data-studio-drawing-clarity-tablet=true] [data-studio-endurance-guard][data-endurance-status=healthy]{display:none}");
    expect(tabletCss).toContain("[data-studio-collaboration-mobile=true]:not([data-studio-collaboration-following=true]){display:none}");
    expect(tabletCss).not.toMatch(/backdrop-filter|transition:\s*all|#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/iu);
  });

  it("removes hardcoded <1024px 11rem viewport height cap on StudioCanvasViewport", () => {
    expect(canvasViewportSrc).not.toContain("max-h-[calc(100dvh-11rem)]");
    expect(canvasViewportSrc).toContain("--studio-mobile-dock-measured-height");
  });
});
