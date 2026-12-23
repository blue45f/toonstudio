// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PromotionEditorPage } from "./PromotionEditorPage";
import { initialPromotionDraft } from "./promotion-draft";
import {
  buildPromotionDraftChecklistCsv,
  escapePromotionEditorCsvCell,
  parsePromotionKindPresetParam,
} from "./promotion-editor-csv";

const mocks = vi.hoisted(() => ({ state: { userId: "artist" } }));

vi.mock("@/shared/lib/store", () => ({
  useApp: Object.assign(
    (selector: (state: { userId: string }) => unknown) => selector(mocks.state),
    { getState: () => mocks.state },
  ),
  useHydrated: () => true,
}));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: () => undefined }));
vi.mock("@/platform/promotion-client", () => ({
  promotionClient: { create: vi.fn(), update: vi.fn(), detail: vi.fn() },
}));

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("PromotionEditorPage preset param & readiness CSV", () => {
  it("parses kindPreset param and builds BOM-prefixed readiness CSV", () => {
    expect(parsePromotionKindPresetParam("trailer")).toBe("trailer");
    expect(parsePromotionKindPresetParam("unknown")).toBeNull();
    expect(escapePromotionEditorCsvCell("=PROMO()")).toBe("'=PROMO()");

    const csv = buildPromotionDraftChecklistCsv(
      { ...initialPromotionDraft(), seriesTitle: "=별빛연대기", title: "첫 공개" },
      "판타지, 성장물",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=별빛연대기");
  });

  it("applies kindPreset on new draft and triggers readiness CSV export", () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:promo-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/community/promote/new?kindPreset=feedback"]}>
        <Routes>
          <Route path="/community/promote/new" element={<PromotionEditorPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect((screen.getByLabelText("소개 유형") as HTMLSelectElement).value).toBe("feedback");

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const exportBtn = screen.getByRole("menuitem", { name: "홍보 작성 점검표 CSV" });
    expect(exportBtn.hasAttribute("data-disabled")).toBe(false);
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
