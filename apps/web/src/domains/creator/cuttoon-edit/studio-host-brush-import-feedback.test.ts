// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement, type ChangeEvent } from "react";
import { afterEach, expect, it, vi } from "vitest";

import * as brushImporter from "../brush/studio-brush-pack-import";
import type { StudioBrushImportReport } from "../brush/studio-brush-import-feedback";
import { createStorageBrushLibraryRepository } from "../brush/studio-brush-library-repository";
import { runStudioHandleBrushPackImportFromMenu } from "./studio-host-workspace-helpers";
import { useI18n } from "@/shared/lib/i18n";

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

async function importFromMenu(savedCount: number) {
  const repository = createStorageBrushLibraryRepository({ getItem: () => null, setItem: vi.fn() });
  const product = { repository, authority: "sqlite" as const, migration: null };
  const commit = vi.fn<typeof brushImporter.importAndCommitStudioBrushProgramFile>().mockResolvedValue({
    saved: { savedCount, skippedDuplicateCount: 1 }, materialized: [],
    result: {
      format: "sutg", brushes: [], unmapped: ["ToolProperty.Ink"], warnings: [],
      rights: { authors: [], licenses: ["CC0"], websites: [], emails: ["artist@example.test"], tags: [] },
    },
  });
  const actions = {
    openBrushLibraryFromMenu: vi.fn(), announceDrawingShortcut: vi.fn(), setError: vi.fn(),
    setBrushPackImporting: vi.fn(), refreshSavedBrushesFromRepository: vi.fn().mockResolvedValue([]),
    onBrushImported: vi.fn<(report: StudioBrushImportReport) => void>(),
  };
  render(createElement("input", {
    type: "file", "aria-label": "Brush pack",
    onChange: (event: ChangeEvent<HTMLInputElement>) => runStudioHandleBrushPackImportFromMenu({
      ...actions, event, productBrushRepository: async () => product,
      loadBrushPackImporter: async () => ({ ...brushImporter, importAndCommitStudioBrushProgramFile: commit }),
      messages: { formatUnknown: "unknown", abrRedirect: "abr", jsonRedirect: "json", noNewItems: "none", importFailed: "failed" },
    }),
  }));
  const file = new File([], "ink.sutg");
  fireEvent.change(screen.getByLabelText("Brush pack"), { target: { files: [file] } });
  await waitFor(() => expect(actions.setBrushPackImporting).toHaveBeenLastCalledWith(false));
  expect(commit).toHaveBeenCalledOnce();
  expect(commit).toHaveBeenCalledWith(file, "sutg", repository);
  return actions;
}

it("메뉴의 짧은 영어 알림과 내 브러시의 권리·호환 정보를 분리한다", async () => {
  useI18n.getState().setLang("en");
  const actions = await importFromMenu(2);
  expect(actions.setError).not.toHaveBeenCalled();
  expect(actions.refreshSavedBrushesFromRepository).toHaveBeenCalledOnce();
  expect(actions.announceDrawingShortcut).toHaveBeenCalledOnce();
  expect(actions.announceDrawingShortcut).toHaveBeenCalledWith("Added 2 brushes · Skipped 1 duplicate · Some settings couldn’t be converted.");
  expect(actions.onBrushImported.mock.calls[0]?.[0]).toMatchObject({
    rights: { emails: ["artist@example.test"] }, unmapped: ["ToolProperty.Ink"],
  });
  expect(actions.openBrushLibraryFromMenu).toHaveBeenCalledOnce();
});

it("새로 저장한 항목이 없을 때는 기존 안내만 남긴다", async () => {
  const actions = await importFromMenu(0);
  expect(actions.setError).toHaveBeenCalledWith("none");
  expect(actions.onBrushImported).not.toHaveBeenCalled();
  expect(actions.announceDrawingShortcut).not.toHaveBeenCalled();
  expect(actions.openBrushLibraryFromMenu).not.toHaveBeenCalled();
});
