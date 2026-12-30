// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { StudioBrushImportFeedback } from "./StudioBrushImportFeedback";
import { StudioBrushLibraryPanel } from "./StudioBrushLibraryPanel";
import { StudioBrushImportFeedbackContext, type StudioBrushImportReport } from "./studio-brush-import-feedback";
import { DEFAULT_STUDIO_BRUSH_SNAPSHOT } from "./studio-brush-library";
import { createStorageBrushLibraryRepository } from "./studio-brush-library-repository";
import { useI18n } from "@/shared/lib/i18n";

const report: StudioBrushImportReport = {
  format: "sutg", savedCount: 2, skippedDuplicateCount: 0, authority: "sqlite",
  warnings: [{ code: "warn.passthrough", params: { text: "raw parser note" } }],
  unmapped: ["Ink:ToolProperty.Stroke"],
  unsupported: [{ scope: "semantic", code: "sut-field", message: "Unknown tool", path: "Pen" }],
  rights: {
    authors: ["Artist"], emails: ["artist@example.test"], websites: ["https://example.test"],
    licenses: ["CC0-1.0"], tags: ["Ink"],
  },
  preservation: { status: "structured-partial", sourceFormat: "sutg", originalBytesUnmodified: true, sourcePayloadAvailable: true },
};

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

it("영어 UI는 짧은 결과만 읽어 주며, 자세히 펼쳐야 원본 기록과 권리 정보를 보여 준다", async () => {
  useI18n.getState().setLang("en");
  render(<StudioBrushImportFeedback report={report} onDismiss={vi.fn()} />);
  expect(screen.getByRole("status").textContent).toBe("Added 2 brushes · Some settings couldn’t be converted.");
  expect(screen.queryByText(/artist@example.test/u)).toBeNull();
  const summary = screen.getByText(/SUTG · Rights and compatibility/u);
  fireEvent.click(summary);
  const details = summary.closest("details");
  await waitFor(() => expect(details?.textContent).toContain("artist@example.test"));
  for (const entry of ["CC0-1.0", "Artist", "https://example.test", "ToolProperty.Stroke", "sut-field", "raw parser note"]) {
    expect(details?.textContent).toContain(entry);
  }
  expect(details?.textContent).not.toMatch(/[가-힣]/u);
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getByRole("status").textContent).not.toMatch(/artist@|ToolProperty|CC0/u);
});

it("메뉴에서 이미 알렸으면 내 브러시를 나중에 열어도 접힌 상세만 남기고 닫기를 전달한다", async () => {
  const onDismiss = vi.fn();
  const repository = createStorageBrushLibraryRepository({ getItem: () => null, setItem: vi.fn() });
  const onBrushesChange = vi.fn();
  render(
    <StudioBrushImportFeedbackContext.Provider value={{ report, onDismiss }}>
      <StudioBrushLibraryPanel currentSnapshot={DEFAULT_STUDIO_BRUSH_SNAPSHOT} brushes={[]}
        onBrushesChange={onBrushesChange} onApplyBrush={vi.fn()} onBrushDeleted={vi.fn()}
        repositoryFactory={async () => ({ authority: "sqlite", repository, migration: null })} />
    </StudioBrushImportFeedbackContext.Provider>,
  );
  await waitFor(() => expect(onBrushesChange).toHaveBeenCalled());
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.getByText(/SUTG · 권리·호환 정보/u).closest("details")?.open).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "가져오기 결과 닫기" }));
  expect(onDismiss).toHaveBeenCalledOnce();
});
