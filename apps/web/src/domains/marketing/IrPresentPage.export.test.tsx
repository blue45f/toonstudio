// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildIrPresentCueSheetCsv,
  filterIrPresentScenes,
  parseInitialIrSceneIndex,
} from "./ir-present-csv";
import { SCENE_META } from "./ir-present-scene-data";
import { IrPresentPage } from "./IrPresentPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("./ir-present-scenes-a", () => ({
  SCENE_NODES_A: Array.from({ length: 12 }, (_, i) => `장면 ${i + 1}`),
}));
vi.mock("./ir-present-scenes-b", () => ({
  SCENE_NODES_B: Array.from({ length: 12 }, (_, i) => `장면 ${i + 13}`),
}));

beforeEach(() => {
  window.history.replaceState(null, "", "/ir/present?scene=5");
  window.localStorage.clear();
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/ir/present");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("IrPresentPage ?scene= deep-link, chapter search & cue-sheet CSV export", () => {
  it("parses ?scene= and #s= params, filters chapters, and escapes formulas in CSV", () => {
    expect(parseInitialIrSceneIndex("?scene=5", "", 24)).toBe(4);
    expect(parseInitialIrSceneIndex("", "#s=3", 24)).toBe(2);

    const rows = SCENE_META.map((s, index) => ({
      index,
      title: s.title,
      kicker: s.kicker,
      audio: s.audio,
      dwell: s.dwell,
    }));
    expect(filterIrPresentScenes(rows, "로드맵")).toHaveLength(1);

    const csv = buildIrPresentCueSheetCsv([
      { ...rows[0]!, title: "=위험씬", kicker: "@표제" },
    ]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=위험씬");
    expect(csv).toContain("'@표제");
  });

  it("restores ?scene=5 on mount, filters chapter dialog, copies link, and exports CSV", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:ir-present");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const { container } = render(<IrPresentPage />);

    expect(container.querySelector(".scene.active")?.textContent).toBe("장면 5");

    fireEvent.click(screen.getByRole("button", { name: "발표 도구" }));
    fireEvent.click(screen.getByRole("button", { name: "목차" }));
    const searchInput = screen.getByTestId("ir-present-chapter-search");
    expect(searchInput.className).toContain("min-h-11");
    fireEvent.change(searchInput, { target: { value: "로드맵" } });

    const copyBtn = screen.getByTestId("ir-present-copy-link");
    const exportBtn = screen.getByTestId("ir-present-export-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(exportBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0]?.[0])).toContain("scene=5");

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
