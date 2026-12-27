// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  installStudioCommandExecutionBindings,
  resetStudioCommandExecutionBindingsForTests,
} from "../hardware/command-execution-registry";
import {
  reportStudioReliabilitySignal,
  resetStudioReliabilityStatus,
} from "../studio-reliability-status-store";
import { StudioMenubarStatusSlots } from "../studio-shell/StudioMenubarStatusSlots";
import { StudioLocalSaveRescueCard } from "./StudioLocalSaveRescueCard";

const EXPECTED_RESCUE_IMAGE_SRC = "/brand/atelier-editorial/atelier-spot-rescue-backup.webp";

afterEach(() => {
  cleanup();
  resetStudioReliabilityStatus();
  resetStudioCommandExecutionBindingsForTests();
  vi.restoreAllMocks();
});

describe("StudioLocalSaveRescueCard", () => {
  it("삽화 이미지 로드 실패 시 대체 보관함 화면으로 안전하게 전환하고 44px 이상 버튼을 유지한다", () => {
    const onExportBackup = vi.fn();
    const onRetrySave = vi.fn();
    const onDismiss = vi.fn();

    render(
      <StudioLocalSaveRescueCard
        channel="save"
        level="failed"
        position={null}
        canExportBackup
        canRetrySave
        onExportBackup={onExportBackup}
        onRetrySave={onRetrySave}
        onDismiss={onDismiss}
      />,
    );

    const img = screen.getByRole("img") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe(EXPECTED_RESCUE_IMAGE_SRC);
    expect(img.getAttribute("width")).toBe("1280");
    expect(img.getAttribute("height")).toBe("720");
    expect(img.className).toContain("object-cover");

    fireEvent.load(img);
    expect(screen.getByTestId("studio-local-save-rescue-fallback")).toBeTruthy();

    const backupBtn = screen.getByTestId("studio-local-save-rescue-backup");
    const retryBtn = screen.getByTestId("studio-local-save-rescue-retry");
    const dismissBtn = screen.getByRole("button", { name: "보관 안내 닫기" });
    expect(backupBtn.className).toContain("min-h-11");
    expect(retryBtn.className).toContain("min-h-11");
    expect(dismissBtn.className).toContain("size-11");

    fireEvent.click(backupBtn);
    fireEvent.click(retryBtn);
    expect(onExportBackup).toHaveBeenCalledOnce();
    expect(onRetrySave).toHaveBeenCalledOnce();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onDismiss).toHaveBeenCalledOnce();
  });
});

describe("StudioMenubarStatusSlots local save rescue integration", () => {
  it("저장 실패 신호가 들어오면 기술 오류문 없이 복구 카드를 띄우고 실제 백업·재저장 명령을 실행한다", async () => {
    const exportBackup = vi.fn();
    const saveDraft = vi.fn();
    const dispose = installStudioCommandExecutionBindings([
      { commandId: "file.export-backup", label: "백업 (.json)", execute: exportBackup, disabled: false },
    ]);

    try {
      render(
        <header data-studio-menubar-primary="true">
          <StudioMenubarStatusSlots />
          <button type="button" aria-label="초안 저장" onClick={saveDraft}>
            초안 저장
          </button>
        </header>,
      );

      expect(screen.queryByTestId("studio-local-save-rescue-card")).toBeNull();

      act(() => {
        reportStudioReliabilitySignal({
          channel: "save",
          level: "failed",
          title: "SQLite OPFS error",
          detail: "QuotaExceededError at opfs-writer.ts:91",
          at: 2_000,
        });
      });

      const card = await screen.findByTestId("studio-local-save-rescue-card");
      expect(card.textContent).not.toContain("SQLite");
      expect(card.textContent).not.toContain("OPFS");
      expect(card.textContent).not.toContain("QuotaExceededError");

      fireEvent.click(screen.getByTestId("studio-local-save-rescue-backup"));
      fireEvent.click(screen.getByTestId("studio-local-save-rescue-retry"));
      expect(exportBackup).toHaveBeenCalledOnce();
      expect(saveDraft).toHaveBeenCalledOnce();

      fireEvent.click(screen.getByRole("button", { name: "보관 안내 닫기" }));
      expect(screen.queryByTestId("studio-local-save-rescue-card")).toBeNull();

      // 새로운 실패 신호가 오면 숨기지 않고 다시 안내한다.
      act(() => {
        reportStudioReliabilitySignal({
          channel: "storage",
          level: "degraded",
          title: "storage warning",
          at: 3_000,
        });
      });
      const reopened = await screen.findByTestId("studio-local-save-rescue-card");
      expect(reopened.getAttribute("data-rescue-channel")).toBe("storage");
      expect(reopened.getAttribute("data-rescue-level")).toBe("degraded");
    } finally {
      dispose();
    }
  });

  it("연결된 백업·저장 실행기가 없으면 버튼을 비활성화하고 이유를 안내하며 save 슬롯이 없으면 중복 마운트하지 않는다", async () => {
    const view = render(<StudioMenubarStatusSlots ids={["endurance"]} />);
    act(() => {
      reportStudioReliabilitySignal({ channel: "save", level: "failed", title: "fail", at: 4_000 });
    });
    expect(screen.queryByTestId("studio-local-save-rescue-card")).toBeNull();
    view.unmount();

    render(<StudioMenubarStatusSlots />);
    const card = await screen.findByTestId("studio-local-save-rescue-card");
    const backupBtn = screen.getByTestId("studio-local-save-rescue-backup") as HTMLButtonElement;
    const retryBtn = screen.getByTestId("studio-local-save-rescue-retry") as HTMLButtonElement;
    expect(backupBtn.disabled).toBe(true);
    expect(retryBtn.disabled).toBe(true);
    expect(card.textContent).toContain("원고가 열린 화면에서 백업을 내려받을 수 있어요.");
  });
});
