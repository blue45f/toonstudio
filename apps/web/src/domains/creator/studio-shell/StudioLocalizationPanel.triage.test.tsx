// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { studioLocalizationProjectStorageKey, writeStudioLocalizationProject } from "../localization/localization-project-store";
import type { StudioLocalizationUnit } from "../localization/localization-workflow";
import { StudioLocalizationPanel } from "./StudioLocalizationPanel";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

it("차단과 경고 문구를 따로 찾으면서 선택과 저장본을 보존한다", () => {
  useI18n.setState({ lang: "ko" });
  const projectId = "localization-qa-filter";
  const now = "2026-12-16T00:00:00.000Z";
  const complete: StudioLocalizationUnit = {
    id: "complete", sourceLocale: "ko-KR", targetLocale: "en-US",
    kind: "dialogue", sourceText: "이미 검수한 원고", translatedText: "Reviewed",
    status: "complete", glossary: [], sourceRemoved: true, backgroundRestored: true,
    letteringApplied: true, readingOrderAssigned: true, fontAvailable: true, updatedAt: now,
  };
  writeStudioLocalizationProject(window.localStorage, {
    schemaVersion: 1, projectId, updatedAt: now,
    units: [
      complete,
      { ...complete, id: "overflow", sourceText: "긴 대사", status: "layout-check",
        balloonFit: { availableWidth: 40, renderedWidth: 60, availableHeight: 30, renderedHeight: 20,
          actualFontSize: 14, minimumFontSize: 14, lineCount: 1, maxLineCount: 2 } },
      { ...complete, id: "glossary", sourceText: "이름이 다른 대사", status: "layout-check",
        glossary: [{ sourceTerm: "마루", expectedTarget: "Maru", actualTarget: "Malu", required: false }] },
    ],
  });
  const key = studioLocalizationProjectStorageKey(projectId);
  const original = window.localStorage.getItem(key);
  expect(original).not.toBeNull();
  render(<StudioLocalizationPanel projectId={projectId} />);
  const filter = screen.getByRole("combobox", { name: "검수 문제 필터" });
  const ready = /이미 검수한 원고/u;
  const overflow = /긴 대사/u;
  const glossary = /이름이 다른 대사/u;
  expect(screen.getByRole("button", { name: ready }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: /긴 대사.*차단 1 · 경고 0/u })).toBeTruthy();
  fireEvent.change(filter, { target: { value: "error" } });
  expect(screen.queryByRole("button", { name: ready })).toBeNull();
  expect(screen.queryByRole("button", { name: glossary })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: overflow }));
  expect(screen.getByText(/말풍선에서 글자가 넘쳐요/u)).toBeTruthy();
  fireEvent.change(filter, { target: { value: "warning" } });
  expect(screen.queryByRole("button", { name: overflow })).toBeNull();
  expect(screen.getByRole("button", { name: /이름이 다른 대사.*차단 0 · 경고 1/u })).toBeTruthy();
  fireEvent.change(filter, { target: { value: "all" } });
  expect(screen.getByRole("button", { name: overflow }).getAttribute("aria-pressed")).toBe("true");
  expect(window.localStorage.getItem(key)).toBe(original);
});
