// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  installStudioCommandExecutionBindings,
  resetStudioCommandExecutionBindingsForTests,
} from "../hardware/command-execution-registry";
import { StudioDocumentLayoutContext } from "../studio-router/studio-document-layout-context";
import { createStudioSaveSyncSignalStore } from "../workspace/save-sync-signals";
import { StudioCanvasFocusBar, StudioCanvasFocusHost } from "./StudioCanvasFocusBar";
import { DEFAULT_STUDIO_CANVAS_FOCUS_MODE, setStudioCanvasFocusMode } from "./studio-canvas-focus-mode";
import { StudioCanvasQuickProofPopover } from "./StudioCanvasQuickProofPopover";

const HANGUL_RE = /[가-힣]/u;

function createLayoutValue() {
  return {
    documentKey: "doc-proof-1",
    documentId: "doc-proof-1",
    documentWorkspace: "draw" as const,
    draftId: null,
    draftSessionEpoch: 0,
    instantWorkId: "instant-proof-1",
    liveInviteRoleParam: null,
    liveRoomParam: null,
    projectId: "proj-proof-1",
    remixId: null,
    workId: null,
  };
}

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  setStudioCanvasFocusMode(DEFAULT_STUDIO_CANVAS_FOCUS_MODE);
  resetStudioCommandExecutionBindingsForTests();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-studio-canvas-focus-mode");
  resetStudioCommandExecutionBindingsForTests();
  vi.restoreAllMocks();
});

describe("StudioCanvasQuickProofPopover", () => {
  it("opens on trigger tap, exposes 44px controls without backdrop-blur, and closes on Escape or outside click with focus restoration", () => {
    const onFlip = vi.fn();
    const onResetRot = vi.fn();
    const onCvd = vi.fn();

    render(
      <StudioCanvasQuickProofPopover
        saveState="saved"
        rotationDegrees={90}
        onToggleFlipHorizontal={onFlip}
        onResetRotation={onResetRot}
        onChangeColorVisionMode={onCvd}
      />,
    );

    const trigger = screen.getByRole("button", { name: "보기 교정 · 로컬 저장됨" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.className).toContain("min-h-11");
    expect(trigger.className).not.toContain("backdrop-blur");

    const dot = trigger.querySelector<HTMLElement>('[data-studio-proof-sync-dot="true"]');
    expect(dot?.className).toContain("size-1.5");
    expect(dot?.className).toContain("bg-good");

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    const dialog = screen.getByRole("dialog", { name: "보기 교정" });
    expect(dialog.className).not.toContain("backdrop-blur");
    expect(within(dialog).getByRole("status").textContent).toContain("로컬 저장됨");

    for (const btn of dialog.querySelectorAll<HTMLButtonElement>("button")) {
      expect(btn.className).toContain("min-h-11");
      expect(btn.className).not.toContain("backdrop-blur");
      expect(btn.className).not.toContain("transition-all");
    }

    fireEvent.click(within(dialog).getByRole("button", { name: /좌우 반전/u }));
    expect(onFlip).toHaveBeenCalledOnce();

    fireEvent.click(within(dialog).getByRole("button", { name: /각도 0° 맞춤/u }));
    expect(onResetRot).toHaveBeenCalledOnce();

    fireEvent.click(within(dialog).getByRole("radio", { name: "흑백 명암 미리보기" }));
    expect(onCvd).toHaveBeenCalledWith("grayscale");

    // Escape closes and restores focus to trigger
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "보기 교정" })).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);

    // Outside pointerdown closes
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "보기 교정" })).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog", { name: "보기 교정" })).toBeNull();
  });

  it("wires live command-execution-registry bindings for flip (including H key), rotation reset, and CVD modes", () => {
    const flipExec = vi.fn();
    const resetRotExec = vi.fn();
    const grayscaleExec = vi.fn();
    const deutanExec = vi.fn();

    const dispose = installStudioCommandExecutionBindings([
      { commandId: "view.flip-horizontal", label: "수평 반전", execute: flipExec, disabled: false },
      { commandId: "view.reset-rotation", label: "보기 회전 초기화 (90°)", execute: resetRotExec, disabled: false },
      { commandId: "view.color-vision-original", label: "색각 검수 · 원본", execute: vi.fn(), disabled: false },
      { commandId: "view.color-vision-grayscale", label: "색각 검수 · 흑백 명암", execute: grayscaleExec, disabled: false },
      { commandId: "view.color-vision-deuteranopia", label: "색각 검수 · 2형 적록", execute: deutanExec, disabled: false },
    ]);

    try {
      render(
        <StudioDocumentLayoutContext.Provider value={createLayoutValue()}>
          <StudioCanvasFocusHost />
        </StudioDocumentLayoutContext.Provider>,
      );

      fireEvent.click(screen.getByRole("button", { name: /보기 교정/u }));
      const dialog = screen.getByRole("dialog", { name: "보기 교정" });
      const flipBtn = within(dialog).getByRole("button", { name: /좌우 반전/u });
      const resetBtn = within(dialog).getByRole("button", { name: /각도 0° 맞춤 · 90°/u });

      expect(flipBtn.getAttribute("aria-pressed")).toBe("false");
      fireEvent.click(flipBtn);
      expect(flipExec).toHaveBeenCalledTimes(1);
      expect(flipBtn.getAttribute("aria-pressed")).toBe("true");

      // H keyboard shortcut inside open popover toggles flip, ignores key repeat, and does not propagate to window
      const windowKeySpy = vi.fn();
      window.addEventListener("keydown", windowKeySpy);
      try {
        fireEvent.keyDown(document, { key: "h" });
        expect(flipExec).toHaveBeenCalledTimes(2);
        expect(flipBtn.getAttribute("aria-pressed")).toBe("false");
        expect(windowKeySpy).not.toHaveBeenCalled();

        fireEvent.keyDown(document, { key: "h", repeat: true });
        expect(flipExec).toHaveBeenCalledTimes(2);
      } finally {
        window.removeEventListener("keydown", windowKeySpy);
      }

      fireEvent.click(resetBtn);
      expect(resetRotExec).toHaveBeenCalledOnce();

      fireEvent.click(within(dialog).getByRole("radio", { name: "흑백 명암 미리보기" }));
      expect(grayscaleExec).toHaveBeenCalledOnce();

      fireEvent.click(within(dialog).getByRole("radio", { name: "2형 적록 색각 시뮬레이션" }));
      expect(deutanExec).toHaveBeenCalledOnce();
    } finally {
      dispose();
    }
  });

  it("disables flip, rotation reset, and CVD controls without mutating DOM transform or filter when no runtime command bindings are installed", () => {
    render(
      <div>
        <div data-studio-canvas-viewport="true">
          <div
            data-studio-post-processing-scope=""
            data-studio-canvas-rotation="15"
            style={{ transform: "rotate(15deg)" }}
          />
        </div>
        <StudioCanvasQuickProofPopover saveState="saved" />
      </div>,
    );

    const scope = document.querySelector<HTMLElement>("[data-studio-post-processing-scope]")!;
    fireEvent.click(screen.getByRole("button", { name: "보기 교정 · 로컬 저장됨" }));
    const dialog = screen.getByRole("dialog", { name: "보기 교정" });

    const flipBtn = within(dialog).getByRole<HTMLButtonElement>("button", { name: /좌우 반전/u });
    const resetBtn = within(dialog).getByRole<HTMLButtonElement>("button", { name: /각도 0° 맞춤 · 15°/u });
    const radios = within(dialog).getAllByRole<HTMLButtonElement>("radio");
    expect(flipBtn.disabled).toBe(true);
    expect(flipBtn.getAttribute("title")).toBe("캔버스 반전 명령이 연결되지 않았어요.");
    expect(resetBtn.disabled).toBe(true);
    expect(resetBtn.getAttribute("title")).toBe("캔버스 회전 초기화 명령이 연결되지 않았어요.");
    for (const radio of radios) {
      expect(radio.disabled).toBe(true);
    }

    fireEvent.click(flipBtn);
    fireEvent.keyDown(document, { key: "h" });
    fireEvent.click(resetBtn);
    for (const radio of radios) {
      fireEvent.click(radio);
    }
    expect(scope.dataset.studioProofFlipH).toBeUndefined();
    expect(scope.dataset.studioProofRotation).toBeUndefined();
    expect(scope.style.transform).toBe("rotate(15deg)");
    expect(scope.style.filter).toBe("");
    expect(document.getElementById("cvd-protanopia")).toBeNull();
  });

  it("blocks disabled command bindings and never falls back to mutating the viewport DOM", () => {
    const flipExec = vi.fn();
    const resetRotExec = vi.fn();
    const cvdExec = vi.fn();
    const dispose = installStudioCommandExecutionBindings([
      { commandId: "view.flip-horizontal", label: "수평 반전", execute: flipExec, disabled: true },
      { commandId: "view.reset-rotation", label: "보기 회전 초기화 (15°)", execute: resetRotExec, disabled: true },
      { commandId: "view.color-vision-original", label: "색각 검수 · 원본", execute: cvdExec, disabled: true },
      { commandId: "view.color-vision-grayscale", label: "색각 검수 · 흑백 명암", execute: cvdExec, disabled: true },
      { commandId: "view.color-vision-protanopia", label: "색각 검수 · 1형 적록", execute: cvdExec, disabled: true },
      { commandId: "view.color-vision-deuteranopia", label: "색각 검수 · 2형 적록", execute: cvdExec, disabled: true },
      { commandId: "view.color-vision-tritanopia", label: "색각 검수 · 3형 청황", execute: cvdExec, disabled: true },
    ]);

    try {
      render(
        <div>
          <div data-studio-canvas-viewport="true">
            <div
              data-studio-post-processing-scope=""
              data-studio-canvas-rotation="15"
              style={{ transform: "rotate(15deg)" }}
            />
          </div>
          <StudioCanvasQuickProofPopover saveState="saved" />
        </div>,
      );

      const scope = document.querySelector<HTMLElement>("[data-studio-post-processing-scope]")!;
      fireEvent.click(screen.getByRole("button", { name: "보기 교정 · 로컬 저장됨" }));
      const dialog = screen.getByRole("dialog", { name: "보기 교정" });

      const flipBtn = within(dialog).getByRole<HTMLButtonElement>("button", { name: /좌우 반전/u });
      const resetBtn = within(dialog).getByRole<HTMLButtonElement>("button", { name: /각도 0° 맞춤 · 15°/u });
      const radios = within(dialog).getAllByRole<HTMLButtonElement>("radio");

      expect(flipBtn.disabled).toBe(true);
      expect(resetBtn.disabled).toBe(true);
      for (const radio of radios) {
        expect(radio.disabled).toBe(true);
      }

      fireEvent.click(flipBtn);
      fireEvent.keyDown(document, { key: "h" });
      fireEvent.click(resetBtn);
      for (const radio of radios) {
        fireEvent.click(radio);
      }

      expect(flipExec).not.toHaveBeenCalled();
      expect(resetRotExec).not.toHaveBeenCalled();
      expect(cvdExec).not.toHaveBeenCalled();
      expect(scope.dataset.studioProofFlipH).toBeUndefined();
      expect(scope.dataset.studioProofRotation).toBeUndefined();
      expect(scope.style.transform).toBe("rotate(15deg)");
      expect(scope.style.filter).toBe("");
    } finally {
      dispose();
    }
  });

  it("never falls back to DOM filter for disabled or unregistered CVD modes when any CVD binding is installed", () => {
    const originalExec = vi.fn();
    const grayscaleExec = vi.fn();
    const dispose = installStudioCommandExecutionBindings([
      { commandId: "view.color-vision-original", label: "색각 검수 · 원본", execute: originalExec, disabled: false },
      { commandId: "view.color-vision-grayscale", label: "색각 검수 · 흑백 명암", execute: grayscaleExec, disabled: true },
    ]);

    try {
      render(
        <div>
          <div data-studio-canvas-viewport="true">
            <div data-studio-post-processing-scope="" />
          </div>
          <StudioCanvasQuickProofPopover saveState="saved" />
        </div>,
      );

      const scope = document.querySelector<HTMLElement>("[data-studio-post-processing-scope]")!;
      fireEvent.click(screen.getByRole("button", { name: "보기 교정 · 로컬 저장됨" }));
      const dialog = screen.getByRole("dialog", { name: "보기 교정" });

      fireEvent.click(within(dialog).getByRole("radio", { name: "흑백 명암 미리보기" }));
      fireEvent.click(within(dialog).getByRole("radio", { name: "1형 적록 색각 시뮬레이션" }));
      expect(grayscaleExec).not.toHaveBeenCalled();
      expect(scope.style.filter).toBe("");

      fireEvent.click(within(dialog).getByRole("radio", { name: "색각 미리보기 끄기 · 원본 색상" }));
      expect(originalExec).toHaveBeenCalledOnce();
      expect(scope.style.filter).toBe("");
    } finally {
      dispose();
    }
  });

  it("syncs the selected CVD radio read-only from the runtime viewport filter on open without writing DOM filter", () => {
    const dispose = installStudioCommandExecutionBindings([
      { commandId: "view.color-vision-original", label: "색각 검수 · 원본", execute: vi.fn(), disabled: false },
      { commandId: "view.color-vision-grayscale", label: "색각 검수 · 흑백 명암", execute: vi.fn(), disabled: false },
    ]);

    try {
      render(
        <div>
          <div data-studio-canvas-viewport="true">
            <div data-studio-post-processing-scope="" style={{ filter: "url(#cvd-grayscale)" }} />
          </div>
          <StudioCanvasQuickProofPopover saveState="saved" />
        </div>,
      );

      const scope = document.querySelector<HTMLElement>("[data-studio-post-processing-scope]")!;
      const initialFilter = scope.style.filter;
      const trigger = screen.getByRole("button", { name: "보기 교정 · 로컬 저장됨" });
      fireEvent.click(trigger);

      let dialog = screen.getByRole("dialog", { name: "보기 교정" });
      expect(within(dialog).getByRole("radio", { name: "흑백 명암 미리보기" }).getAttribute("aria-checked")).toBe("true");
      expect(within(dialog).getByRole("radio", { name: "색각 미리보기 끄기 · 원본 색상" }).getAttribute("aria-checked")).toBe("false");
      expect(scope.style.filter).toBe(initialFilter);
      expect(document.getElementById("cvd-grayscale")).toBeNull();

      // 외부 단축키(⌥Q 등)로 필터를 해제한 뒤 다시 열면 원본 선택 상태로 동기화된다.
      fireEvent.keyDown(document, { key: "Escape" });
      scope.style.filter = "";
      fireEvent.click(trigger);
      dialog = screen.getByRole("dialog", { name: "보기 교정" });
      expect(within(dialog).getByRole("radio", { name: "색각 미리보기 끄기 · 원본 색상" }).getAttribute("aria-checked")).toBe("true");
      expect(within(dialog).getByRole("radio", { name: "흑백 명암 미리보기" }).getAttribute("aria-checked")).toBe("false");
    } finally {
      dispose();
    }
  });

  it("honestly disables proof actions when no callbacks, command bindings, or canvas viewport are present", () => {
    render(<StudioCanvasQuickProofPopover saveState="unsaved" />);

    const trigger = screen.getByRole("button", { name: "보기 교정 · 저장 대기" });
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "보기 교정" });

    expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: /좌우 반전/u }).disabled).toBe(true);
    expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: /각도 0° 맞춤/u }).disabled).toBe(true);
    for (const radio of within(dialog).getAllByRole<HTMLButtonElement>("radio")) {
      expect(radio.disabled).toBe(true);
    }
  });

  it("reflects DOM offline status on the trigger dot and popover status line", () => {
    render(
      <div>
        <div data-studio-save-sync-status-center="true">
          <div data-studio-local-save-state="saved" data-studio-cloud-sync-status="offline" />
        </div>
        <StudioCanvasQuickProofPopover saveState="saved" />
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "보기 교정 · 오프라인 보호" });
    expect(trigger.getAttribute("data-studio-proof-sync-status")).toBe("offline");
    fireEvent.click(trigger);
    expect(document.querySelector('[data-studio-proof-sync-line="true"]')?.textContent).toContain("오프라인 보호");
  });

  it("derives real save/sync dot and top 1-line status from saveSyncStore (로컬 저장됨 / 동기화 중 / 오프라인 보호)", () => {
    const store = createStudioSaveSyncSignalStore();
    store.noteBaseline(1);
    store.noteDurableGeneration(1);
    store.noteDurableReceipt({
      savedAtMs: 1_000,
      authority: "opfs-journal",
      sequence: 1,
      revision: 1,
      generation: 1,
    });

    render(
      <StudioCanvasFocusBar
        resolveLiveSaveState
        saveSyncStore={store}
        onPen={vi.fn()}
        onEraser={vi.fn()}
        onBubble={vi.fn()}
        onUndo={vi.fn()}
        onOpenSaveStatus={vi.fn()}
        onExport={vi.fn()}
        onShowAllTools={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", { name: /보기 교정/u });
    expect(trigger.getAttribute("data-studio-proof-sync-status")).toBe("saved");
    fireEvent.click(trigger);

    const statusLine = () => document.querySelector<HTMLElement>('[data-studio-proof-sync-line="true"]')!;
    const dot = () => trigger.querySelector<HTMLElement>('[data-studio-proof-sync-dot="true"]')!;

    expect(statusLine().textContent).toContain("로컬 저장됨");
    expect(dot().className).toContain("bg-good");

    act(() => {
      store.noteEditGeneration(2);
    });
    expect(trigger.getAttribute("data-studio-proof-sync-status")).toBe("syncing");
    expect(statusLine().textContent).toContain("동기화 중");
    expect(dot().className).toContain("bg-accent");

    act(() => {
      store.noteOnline(false);
    });
    expect(trigger.getAttribute("data-studio-proof-sync-status")).toBe("offline");
    expect(statusLine().textContent).toContain("오프라인 보호");
    expect(dot().className).toContain("bg-warn");
  });

  it("renders zero Hangul when switched to English locale", () => {
    useI18n.setState({ lang: "en" });
    render(
      <StudioCanvasQuickProofPopover
        saveState="saved"
        rotationDegrees={45}
        onToggleFlipHorizontal={vi.fn()}
        onResetRotation={vi.fn()}
        onChangeColorVisionMode={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", { name: "View proof · Saved locally" });
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "View proof" });
    expect(HANGUL_RE.test(trigger.textContent ?? "")).toBe(false);
    expect(HANGUL_RE.test(dialog.textContent ?? "")).toBe(false);
    expect(HANGUL_RE.test(dialog.getAttribute("aria-label") ?? "")).toBe(false);
  });
});
