// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioFloatingToolPopover } from "../workspace/StudioFloatingToolPopover";

import { consumeStudioAiSuperSuiteOpenRequest, requestStudioAiSuperSuiteOpen } from "./studio-ai-super-suite-intent";
import { preloadStudioAiSuperSuiteModal } from "./studio-ai-super-suite-loader";
import { StudioAiProductionLaunchpad } from "./StudioAiProductionLaunchpad";
import { StudioAiSuperSuiteGateway } from "./StudioAiSuperSuiteGateway";

/** 실제 원고의 window bubble pointerdown 닫기 계약에 제품 팝오버·런처·Gateway를 연결한다. */
function AiPopoverOwner({ onOutsideDismiss }: { readonly onOutsideDismiss: () => void }) {
  const [open, setOpen] = useState(true);
  const triggerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && (
        triggerRef.current?.contains(target)
        || target.closest("[data-studio-tool-popover]")
        || target.closest("[data-studio-main-menu], [data-studio-app-menubar]")
      )) return;
      onOutsideDismiss();
      setOpen(false);
    };
    window.addEventListener("pointerdown", dismissOutside);
    return () => window.removeEventListener("pointerdown", dismissOutside);
  }, [open, onOutsideDismiss]);

  return <>
    <div ref={triggerRef}>
      <button type="button" onClick={() => setOpen(true)}>AI 어시스트 열기</button>
      <StudioFloatingToolPopover id="ai-group" open={open} desktopWindow={{
        label: "AI 도우미", surfaceId: "ai-suite-pointer-regression", onClose: () => setOpen(false),
        defaultLayout: { version: 2, xRatio: 0.7, yRatio: 0.08, width: 440, height: 640,
          dock: "free", positionLocked: false, sizeLocked: false },
      }}>
        <StudioAiProductionLaunchpad imageConfigured={false} textConfigured={false}
          onPreloadSuperSuite={preloadStudioAiSuperSuiteModal}
          onOpenSuperSuite={() => requestStudioAiSuperSuiteOpen()} />
        <StudioAiSuperSuiteGateway workspaceId="ai-suite-pointer-regression" onApplyPrompt={() => undefined} />
      </StudioFloatingToolPopover>
    </div>
    <button type="button">원고 바깥 클릭 대상</button>
  </>;
}

function pointerClick(element: Element) {
  fireEvent.pointerDown(element, { button: 0, pointerType: "mouse" });
  fireEvent.pointerUp(element, { button: 0, pointerType: "mouse" });
  fireEvent.click(element);
}

async function openSuite() {
  const launcher = screen.getByRole("button", { name: /^화풍·연출 레시피 만들기/u });
  launcher.focus();
  pointerClick(launcher);
  const dialog = await screen.findByTestId("studio-ai-super-suite-modal", {}, { timeout: 15_000 });
  expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "슈퍼 스위트 닫기" }));
  return { launcher, dialog };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  consumeStudioAiSuperSuiteOpenRequest();
  // jsdom에는 레이아웃이 없으므로 기존 모달 계약의 포커스 가능 여부만 제공한다.
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(() => {
    const rectangles = [new DOMRect(0, 0, 100, 44)];
    return Object.assign(rectangles, { item: (index: number) => rectangles[index] ?? null });
  });
});

afterEach(() => {
  cleanup();
  consumeStudioAiSuperSuiteOpenRequest();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each([false, true])("AI 팝오버와 실제 Suite 포털 · desktop=%s", (desktop) => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: desktop && query === "(min-width: 1024px)", media: query, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(),
      removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
  });

  it("포인터로 콘티 탭과 본문을 편집해도 부모를 유지하며 실제 바깥 클릭은 닫는다", async () => {
    const onOutsideDismiss = vi.fn();
    render(<AiPopoverOwner onOutsideDismiss={onOutsideDismiss} />);
    const parentPopover = document.querySelector('[data-studio-tool-popover="ai-group"]');
    expect(parentPopover).not.toBeNull();

    // 지연 로드된 모달이 DOM에 붙는 첫 순간의 입력을 재현한다.
    const firstCommit = Promise.withResolvers<HTMLElement>();
    const observer = new MutationObserver(() => {
      const dialog = screen.queryByTestId("studio-ai-super-suite-modal");
      if (dialog) firstCommit.resolve(dialog);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const opening = openSuite();
    const dialog = await Promise.race([firstCommit.promise, opening.then(({ dialog }) => dialog)])
      .finally(() => observer.disconnect());
    const director = within(dialog).getByRole("tab", { name: "콘티 자동 디렉터" });
    pointerClick(director);

    expect(screen.queryByTestId("studio-ai-super-suite-modal")).toBe(dialog);
    expect(document.querySelector('[data-studio-tool-popover="ai-group"]')).toBe(parentPopover);
    expect(director.getAttribute("aria-selected")).toBe("true");
    const { launcher } = await opening;
    const story = within(dialog).getByTestId("tooning-pillar-tg");
    const body = within(story).getByLabelText<HTMLTextAreaElement>("스토리 본문");
    fireEvent.pointerDown(body, { pointerType: "touch" });
    body.focus();
    fireEvent.change(body, { target: { value: "탭을 누른 뒤에도 작성한 본문을 보존한다." } });
    expect(document.activeElement).toBe(body);
    expect(body.value).toBe("탭을 누른 뒤에도 작성한 본문을 보존한다.");
    expect(onOutsideDismiss).not.toHaveBeenCalled();

    pointerClick(within(dialog).getByRole("button", { name: "슈퍼 스위트 닫기" }));
    expect(screen.queryByTestId("studio-ai-super-suite-modal")).toBeNull();
    expect(document.activeElement).toBe(launcher);
    expect(document.querySelector('[data-studio-tool-popover="ai-group"]')).not.toBeNull();
    expect(onOutsideDismiss).not.toHaveBeenCalled();

    fireEvent.pointerDown(screen.getByRole("button", { name: "원고 바깥 클릭 대상" }));
    expect(document.querySelector('[data-studio-tool-popover="ai-group"]')).toBeNull();
    expect(onOutsideDismiss).toHaveBeenCalledOnce();
  });

  it("Escape와 스크림은 모달만 닫고 AI 팝오버와 런처 포커스를 복원한다", async () => {
    const onOutsideDismiss = vi.fn();
    render(<AiPopoverOwner onOutsideDismiss={onOutsideDismiss} />);
    const { launcher, dialog } = await openSuite();
    const close = within(dialog).getByRole("button", { name: "슈퍼 스위트 닫기" });
    close.focus();
    fireEvent.keyDown(close, { key: "Escape" });
    expect(screen.queryByTestId("studio-ai-super-suite-modal")).toBeNull();
    expect(document.activeElement).toBe(launcher);
    expect(document.querySelector('[data-studio-tool-popover="ai-group"]')).not.toBeNull();

    await openSuite();
    const backdrop = document.querySelector('[data-studio-ai-super-suite-overlay="true"] [data-studio-modal-backdrop="true"]');
    if (!backdrop) throw new Error("실제 Suite 스크림을 찾을 수 없습니다.");
    pointerClick(backdrop);
    expect(screen.queryByTestId("studio-ai-super-suite-modal")).toBeNull();
    expect(document.activeElement).toBe(launcher);
    expect(document.querySelector('[data-studio-tool-popover="ai-group"]')).not.toBeNull();
    expect(onOutsideDismiss).not.toHaveBeenCalled();
  });
});
