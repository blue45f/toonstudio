// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Folder, Pencil } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  StudioAppMenubar,
  StudioHudPill,
  StudioQuickActionsBar,
  StudioStatusBar,
  StudioToolBelt,
  StudioToolbarDivider,
  StudioToolbarCluster,
} from "../workspace/chrome-ui";
import { StudioFloatingToolPopover } from "../workspace/StudioFloatingToolPopover";
import {
  StudioContextActionButton,
  StudioDockButton,
  type StudioDockButtonProps,
  StudioDockNavButton,
  StudioKbdBadge,
  StudioMenuPopoverHeader,
  StudioMenuSubtabs,
} from "../workspace/chrome-tool-buttons";
import {
  StudioEdgeRailButton,
  StudioRailToolButton,
  type StudioRailToolButtonProps,
  StudioToolIdentity,
  StudioVerticalToolRail,
} from "../workspace/chrome-tool-rail";
import {
  STUDIO_DUAL_COLOR_WELL_HINTS,
  StudioDualColorWell,
} from "../workspace/StudioDualColorWell";

import { useI18n } from "@/shared/lib/i18n";

afterEach(cleanup);

// 셸 문구(툴벨트·툴레일 이름, 그룹 구분선)는 이제 로케일을 따라간다. jsdom 의 기본 navigator
// 로케일은 en 이라, 한국어 문구를 검증하는 케이스는 검증 대상 로케일을 명시해야 한다.
beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

describe("studio chrome UI", () => {
  it("translates rail tool labels from the shared tool catalogue outside Korean", () => {
    // 측정된 결함(#14): en 로케일에서 좌측 레일 34개 중 32개가 한국어였다. 라벨은 버튼마다
    // 박힌 리터럴이라 `t()`를 타지 않았다. 이제 버튼에 이미 붙어 있는 `data-studio-rail-tool-id`
    // 로 도구 카탈로그 번역(75개 팩에 이미 있는 `studio.settings.tool.*`)을 찾아 갈아끼운다.
    // 단축키 표기는 로케일과 무관하므로 그대로 따라간다.
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <StudioRailToolButton
        data-studio-rail-tool-id="select"
        icon={Pencil}
        label="선택 (V)"
      />
    );
    expect(container.innerHTML).toContain('aria-label="Select (V)"');
    expect(container.innerHTML).not.toContain("선택");
  });

  it("uses the shared Korean tool name while preserving the hand action", () => {
    const onClick = vi.fn();
    render(
      <StudioRailToolButton
        data-studio-rail-tool-id="hand"
        icon={Pencil}
        label="핸드 (팬)"
        onClick={onClick}
      />
    );
    const button = screen.getByRole("button", { name: "화면 이동" });
    expect(button.getAttribute("data-studio-rail-tool-id")).toBe("hand");
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("renders labeled toolbar dividers for competitor-style tool groups", () => {
    const html = renderToStaticMarkup(<StudioToolbarDivider label="도구" />);
    expect(html).toContain('role="separator"');
    expect(html).toContain("aria-label=\"도구\"");
    expect(html).toContain("도구");
    expect(html).toContain("uppercase");
  });

  it("groups toolbar clusters with accessible labels and draw-app shell frame", () => {
    const html = renderToStaticMarkup(
      <StudioToolbarCluster label="그리기 도구">
        <button type="button">펜</button>
      </StudioToolbarCluster>
    );
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="그리기 도구"');
    expect(html).toContain("rounded-xl");
    expect(html).toContain("border-line");
    // 스크롤 벨트 안에서 클러스터는 고유 폭을 유지해야 한다 — max-w-full 캡은
    // 뷰포트보다 넓은 클러스터의 꼬리 버튼을 다음 클러스터 밑에 깔았다(320px 회귀).
    expect(html).not.toContain("max-w-full");
  });

  it("floating tool popover is a portal host (closed renders nothing)", () => {
    expect(renderToStaticMarkup(<StudioFloatingToolPopover open={false}>x</StudioFloatingToolPopover>)).toBe("");
    expect(typeof StudioFloatingToolPopover).toBe("function");
  });

  it("renders a full tool-belt rail for the immersive draw-app shell", () => {
    // 셸 이름이 로케일을 따라가므로 클라이언트 렌더로 검증한다. `renderToStaticMarkup` 은
    // zustand v5 의 서버 스냅샷(= 스토어 **초기** 상태)을 읽어 테스트가 고정한 로케일을 보지
    // 못한다 — 앱은 항상 클라이언트 렌더이므로 이쪽이 실제 동작에도 더 가깝다.
    const { container } = render(
      <StudioToolBelt>
        <button type="button">펜</button>
      </StudioToolBelt>
    );
    const html = container.innerHTML;
    expect(html).toContain('role="toolbar"');
    expect(html).toContain('data-studio-tool-belt="true"');
    expect(html).toContain("스튜디오 도구");
    expect(html).toContain("sticky");
    expect(html).toContain("flex-nowrap");
  });

  it("renders a compact app menubar for canvas-max chrome", () => {
    const html = renderToStaticMarkup(
      <StudioAppMenubar>
        <span>스튜디오</span>
      </StudioAppMenubar>
    );
    expect(html).toContain('data-testid="studio-menubar"');
    expect(html).toContain('data-testid="studio-menubar-scroll"');
    expect(html).toContain('data-studio-app-menubar="true"');
    expect(html).toContain('role="region"');
    expect(html).not.toContain('role="banner"');
    expect(html).toContain('data-studio-skip-link="true"');
    expect(html).toContain("max-md:overflow-visible");
    expect(html).toContain("md:overflow-hidden");
    expect(html).toContain("h-11");
    expect(html).toContain("스튜디오");
  });

  it("moves keyboard focus to the studio canvas workspace when the menubar skip link is activated", () => {
    render(
      <main id="main-content" tabIndex={-1}>
        <StudioAppMenubar>
          <button type="button">파일</button>
        </StudioAppMenubar>
        <div id="studio-canvas-workspace" tabIndex={-1}>
          캔버스 본문
        </div>
      </main>
    );
    expect(document.querySelectorAll('main [role="banner"]')).toHaveLength(0);
    const skipLink = screen.getByRole("link", { name: "캔버스로 이동" });
    expect(skipLink.getAttribute("href")).toBe("#studio-canvas-workspace");
    fireEvent.click(skipLink);
    expect(document.activeElement?.id).toBe("studio-canvas-workspace");
  });

  it("renders the subRow inside the menubar shell below the scroll row", () => {
    const html = renderToStaticMarkup(
      <StudioAppMenubar subRow={<div data-testid="studio-menubar-subrow-probe">옵션 바</div>}>
        <span>스튜디오</span>
      </StudioAppMenubar>
    );
    const scrollIndex = html.indexOf('data-testid="studio-menubar-scroll"');
    const subRowIndex = html.indexOf('data-testid="studio-menubar-subrow-probe"');
    expect(scrollIndex).toBeGreaterThan(-1);
    // 하단 행은 메뉴 스크롤 행보다 뒤(아래)에 오고, 메뉴바 셸을 벗어나지 않는다.
    expect(subRowIndex).toBeGreaterThan(scrollIndex);
    expect(html.indexOf("옵션 바")).toBeGreaterThan(scrollIndex);
  });

  it("renders edge rail buttons for collapsed docks", () => {
    const html = renderToStaticMarkup(
      <StudioEdgeRailButton side="left" label="페이지" icon={Folder} onClick={() => {}} />
    );
    expect(html).toContain('data-studio-edge-rail="left"');
    expect(html).toContain("w-11 min-w-11");
    expect(html).toContain("페이지");
    expect(html).toContain("페이지 펼치기");
  });

  it("renders menu popover header and subtabs with icons", () => {
    const onSelect = vi.fn();
    const html = renderToStaticMarkup(
      <>
        <StudioMenuPopoverHeader icon={Folder} title="에셋" description="템플릿과 효과" />
        <StudioMenuSubtabs
          activeId="template"
          onSelect={onSelect}
          items={[
            { id: "template", label: "템플릿", icon: Folder },
            { id: "pen", label: "펜", icon: Pencil },
          ]}
        />
      </>
    );
    expect(html).toContain("에셋");
    expect(html).toContain("템플릿과 효과");
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain("템플릿");
    expect(html).toContain("text-on-accent");
    expect(html).toContain("max-lg:min-h-11");
  });

  it("keeps mobile dock targets at least 44px and preserves selected-icon contrast", () => {
    const { container } = render(
      <StudioDockButton icon={Pencil} label="펜" active />
    );
    const button = screen.getByRole("button", { name: "펜" });
    const icon = container.querySelector("svg");

    expect(button.className).toContain("min-h-11");
    expect(button.style.minWidth).toBe("44px");
    expect(button.className).toContain("min-w-[44px]");
    expect(button.className).toContain("bg-accent");
    expect(button.className).toContain("text-on-accent");
    expect(icon?.getAttribute("class")).toContain("text-on-accent");
    expect(icon?.getAttribute("class")).not.toContain("text-accent");
  });

  it("preserves selected-icon contrast in the contextual mobile footer", () => {
    const { container } = render(
      <StudioContextActionButton icon={Pencil} label="속성" active />
    );
    const icon = container.querySelector("svg");

    expect(screen.getByRole("button", { name: "속성" }).className).toContain(
      "bg-accent"
    );
    expect(icon?.getAttribute("class")).toContain("text-on-accent");
    expect(icon?.getAttribute("class")).not.toContain("text-accent");
  });

  it("offers motion-coach intent targets on mobile dock controls", () => {
    const html = renderToStaticMarkup(
      <StudioDockButton
        icon={Pencil}
        label="펜"
        hintShortcut="B"
        hintDescription="필압과 보정이 적용되는 자유선을 그립니다."
      />
    );
    expect(html).toContain('data-studio-tool-hint-target="true"');
    expect(html).toContain("min-w-11 flex-none");
    expect(html).toContain("min-h-11");
  });

  it("rejects cross-family preview props on reusable chrome controls", () => {
    const compileTimeInvalidChromeProps = (): void => {
      // @ts-expect-error pause is not a shape preview variant.
      const invalidDock: StudioDockButtonProps = {
        label: "도형",
        hintPreview: "shape",
        hintPreviewVariant: "pause",
      };
      const invalidRail: StudioRailToolButtonProps = {
        icon: Pencil,
        label: "올가미",
        hintPreview: "lasso",
        // @ts-expect-error zoom-in is not a lasso preview variant.
        hintPreviewVariant: "zoom-in",
      };
      expect(invalidDock).toBeUndefined();
      expect(invalidRail).toBeUndefined();
    };

    expect(compileTimeInvalidChromeProps).toBeTypeOf("function");
  });

  it("keeps secondary mobile navigation targets at least 44px in both axes", () => {
    const html = renderToStaticMarkup(
      <StudioDockNavButton icon={Folder} label="페이지" />
    );
    expect(html).toContain("min-h-11");
    expect(html).toContain("min-w-[44px]");
    expect(html).toContain("min-width:44px");
  });

  it("keeps context-button activation keys out of global canvas shortcuts", () => {
    const onGlobalKeyDown = vi.fn();
    const onClick = vi.fn();
    globalThis.addEventListener("keydown", onGlobalKeyDown);
    try {
      render(<StudioContextActionButton icon={Pencil} label="속성" onClick={onClick} />);
      const button = screen.getByRole("button", { name: "속성" });

      fireEvent.keyDown(button, { key: "Enter" });
      fireEvent.keyDown(button, { key: " " });

      expect(onGlobalKeyDown).not.toHaveBeenCalled();
      fireEvent.click(button);
      expect(onClick).toHaveBeenCalledOnce();
    } finally {
      globalThis.removeEventListener("keydown", onGlobalKeyDown);
    }
  });

  it("keeps disabled dock and rail coaches focusable without duplicate native titles", () => {
    const html = renderToStaticMarkup(
      <>
        <StudioDockButton
          icon={Pencil}
          label="펜"
          disabled
          title="편집 잠금을 먼저 해제하세요"
          hintDescription="필압과 보정이 적용되는 자유선을 그립니다."
        />
        <StudioRailToolButton
          icon={Pencil}
          label="픽셀 펜 (P)"
          description="1픽셀 선을 그립니다."
          disabled
          unavailableReason="이미지 레이어를 먼저 선택하세요."
        />
      </>
    );
    expect(html.match(/data-studio-tool-hint-unavailable="true"/g)).toHaveLength(2);
    expect(html.match(/aria-disabled="true"/g)).toHaveLength(2);
    expect(html.match(/tabindex="0"/g)).toHaveLength(2);
    expect(html).toContain("min-w-11 flex-none");
    expect(html).not.toContain('title="편집 잠금을 먼저 해제하세요"');
  });

  it("renders the vertical tool rail, quick actions, and status bar", () => {
    const html = renderToStaticMarkup(
      <>
        <StudioVerticalToolRail footer={<button type="button">도구 설정</button>}>
          <StudioRailToolButton icon={Pencil} label="펜 (B)" active grouped />
        </StudioVerticalToolRail>
        <StudioQuickActionsBar>
          <button type="button">undo</button>
        </StudioQuickActionsBar>
        <StudioStatusBar>
          <span>100%</span>
        </StudioStatusBar>
      </>
    );
    expect(html).toContain('data-studio-tool-rail="true"');
    expect(html).toContain('data-studio-tool-rail-scroll="true"');
    expect(html).toContain('data-studio-tool-rail-footer="true"');
    expect(html).toContain("도구 설정");
    expect(html).toContain("overflow-hidden");
    expect(html).toContain("overflow-y-auto");
    expect(html).toContain('aria-orientation="vertical"');
    expect(html).toContain('aria-label="펜 (B)"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('data-studio-quick-actions="true"');
    expect(html).toContain('data-studio-status-bar="true"');
    expect(html).toContain(
      'role="group" aria-label="캔버스 상태 및 보기" data-studio-status-bar="true"'
    );
    expect(html).not.toContain('role="status"');
    expect(html).toContain("flex-nowrap");
    expect(html).toContain("overflow-x-auto");
    expect(html).not.toContain("flex-wrap");
    expect(html).toContain("100%");
  });

  it("keeps Korean HUD labels atomic when the canvas status bar narrows", () => {
    const { container } = render(
      <StudioStatusBar>
        <StudioHudPill>필압 민감</StudioHudPill>
        <span>레이아웃 모드</span>
      </StudioStatusBar>
    );
    const statusBar = screen.getByRole("group", { name: "캔버스 상태 및 보기" });
    const pill = container.querySelector('[data-studio-hud-pill="true"]');

    expect(statusBar.className).toContain("min-w-0");
    expect(statusBar.className).toContain("whitespace-nowrap");
    expect(statusBar.className).toContain("[word-break:keep-all]");
    expect(statusBar.className).toContain("[&>*]:shrink-0");
    expect(pill?.className).toContain("shrink-0");
    expect(pill?.className).toContain("whitespace-nowrap");
    expect(pill?.textContent).toBe("필압 민감");
  });

  it("tells launchers apart from direct tools on the rail (감사 §4.3)", () => {
    const html = renderToStaticMarkup(
      <StudioVerticalToolRail>
        <StudioRailToolButton icon={Pencil} label="펜 (B)" />
        <StudioRailToolButton icon={Pencil} label="3D 캐릭터" launcher />
      </StudioVerticalToolRail>
    );
    expect(html.match(/data-studio-rail-launcher="true"/g)).toHaveLength(1);
    expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(1);
    // The direct tool keeps the pill radius; the launcher squares off with a dashed edge.
    expect(html).toContain("rounded-2xl");
    expect(html).toContain("border-dashed");
  });

  it("lets the canvas owner offset the status bar above a measured drawing dock", () => {
    const bottom =
      "calc(var(--studio-draw-options-height, 3.75rem) + max(0.75rem, env(safe-area-inset-bottom)) + 0.75rem)";
    render(
      <StudioStatusBar style={{ bottom }}>
        <span>100%</span>
      </StudioStatusBar>
    );

    expect(
      (screen.getByRole("group", { name: "캔버스 상태 및 보기" }) as HTMLElement)
        .style.bottom
    ).toBe(bottom);
  });

  it("renders CSP/Photopea dual color well with recent swatches and swap", () => {
    const html = renderToStaticMarkup(
      <StudioDualColorWell
        primary="#c45c26"
        secondary="#2a2118"
        recent={["#c45c26", "#1a1410"]}
        onPrimaryChange={() => {}}
        onSecondaryChange={() => {}}
        onSwap={() => {}}
      />
    );
    expect(html).toContain('data-studio-dual-color-well="true"');
    expect(html).toContain('data-studio-color-stack="true"');
    expect(html).toContain('data-studio-color-swap="true"');
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="주 색"');
    expect(html).toContain('aria-label="보조 색"');
    expect(html).toContain("최근 선택 색 #c45c26 적용");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-keyshortcuts="X"');
    expect(html.match(/data-studio-tool-hint-target="true"/gu)).toHaveLength(3);
    expect(html).not.toContain("title=");
  });

  it("assigns distinct semantic previews to primary, secondary, and swap guidance", () => {
    expect(STUDIO_DUAL_COLOR_WELL_HINTS.primary).toMatchObject({
      preview: "color-palette",
      previewVariant: "primary-color",
    });
    expect(STUDIO_DUAL_COLOR_WELL_HINTS.secondary).toMatchObject({
      preview: "color-palette",
      previewVariant: "secondary-color",
    });
    expect(STUDIO_DUAL_COLOR_WELL_HINTS.swap).toMatchObject({
      shortcut: "X",
      preview: "color-palette",
      previewVariant: "swap-colors",
    });
  });

  it("keeps recent colors, both color inputs, and swap keyboard-operable", () => {
    const onPrimaryChange = vi.fn();
    const onSecondaryChange = vi.fn();
    const onSwap = vi.fn();
    const { container } = render(
      <StudioDualColorWell
        primary="#c45c26"
        secondary="#2a2118"
        recent={["#c45c26", "#1a1410"]}
        onPrimaryChange={onPrimaryChange}
        onSecondaryChange={onSecondaryChange}
        onSwap={onSwap}
      />
    );

    const activeRecent = screen.getByRole("button", {
      name: "최근 선택 색 #c45c26 적용",
    });
    const nextRecent = screen.getByRole("button", {
      name: "최근 선택 색 #1a1410 적용",
    });
    expect(activeRecent.getAttribute("aria-pressed")).toBe("true");
    expect(nextRecent.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(nextRecent);
    expect(onPrimaryChange).toHaveBeenCalledWith("#1a1410");

    const primary = screen.getByRole("button", { name: "주 색" });
    const secondary = screen.getByRole("button", { name: "보조 색" });
    expect(primary.tabIndex).toBe(0);
    expect(secondary.tabIndex).toBe(0);
    expect(primary.getAttribute("aria-haspopup")).toBe("dialog");
    expect(secondary.getAttribute("aria-haspopup")).toBe("dialog");
    expect(onSecondaryChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "주 색과 보조 색 교체" }));
    expect(onSwap).toHaveBeenCalledOnce();
    expect(container.querySelectorAll("[title]")).toHaveLength(0);
  });

  it("renders shared kbd badge for menu/HUD shortcuts", () => {
    const html = renderToStaticMarkup(<StudioKbdBadge>⌘S</StudioKbdBadge>);
    expect(html).toContain('data-studio-kbd="true"');
    expect(html).toContain("⌘S");
  });

  it("renders Krita/Pixlr tool identity (icon-first) and Concepts/Ibis HUD pills", () => {
    const html = renderToStaticMarkup(
      <>
        <StudioToolIdentity icon={Pencil} title="펜(매끈)" detail="6px · 100%" shortcut="B" />
        <StudioHudPill accent title="배율">
          100%
        </StudioHudPill>
      </>
    );
    expect(html).toContain('data-studio-tool-identity="true"');
    expect(html).toContain('data-studio-tool-identity-icon-first="true"');
    // Title is aria/tooltip; metrics stay visible
    expect(html).toContain("펜(매끈)");
    expect(html).toContain("6px · 100%");
    expect(html).toContain("B");
    expect(html).toContain('data-studio-hud-pill="true"');
    expect(html).toContain('data-studio-hud-pill-accent="true"');
    expect(html).toContain("shrink-0");
    expect(html).toContain("whitespace-nowrap");
    expect(html).toContain("100%");
  });

  it("keeps StudioHudPill readable across light and dark themes without hardcoded dark backdrops", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const html = renderToStaticMarkup(<StudioHudPill>100%</StudioHudPill>);
    expect(html).toContain("border-line-strong");
    expect(html).toContain("bg-card/95");
    expect(html).toContain("text-fg");
    expect(html).not.toContain("bg-panel/70");

    const routeCss = readFileSync(
      resolve(process.cwd(), "apps/web/src/shared/styles/studio-route.css"),
      "utf8",
    );
    const pillRuleMatch = routeCss.match(/\[data-studio-hud-pill="true"\]\s*\{[^}]+\}/u);
    expect(pillRuleMatch?.[0]).toContain("var(--color-card)");
    expect(pillRuleMatch?.[0]).toContain("var(--color-fg)");
    expect(pillRuleMatch?.[0]).not.toContain("oklch(0.25 0.012 66");
  });
});


it("navigates the vertical rail in DOM order without activating or focusing disabled tools", () => {
  render(<StudioVerticalToolRail footer={<button type="button">구성</button>}>
    <button type="button">첫 도구</button><button type="button" disabled>잠긴 도구</button>
    <button type="button">마지막 도구</button>
  </StudioVerticalToolRail>);
  const first = screen.getByRole("button", { name: "첫 도구" });
  const last = screen.getByRole("button", { name: "마지막 도구" });
  const settings = screen.getByRole("button", { name: "구성" });
  first.focus();
  fireEvent.keyDown(first, { key: "ArrowDown" });
  expect(document.activeElement).toBe(last);
  fireEvent.keyDown(last, { key: "End" });
  expect(document.activeElement).toBe(settings);
  fireEvent.keyDown(settings, { key: "Home" });
  expect(document.activeElement).toBe(first);
});
