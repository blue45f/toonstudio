// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ENGINEERING_FIELD_NOTES } from "./engineering-field-notes-content";
import {
  buildEngineeringFieldNotesCsv,
  parseFieldNotesCategoryParam,
  parseFieldNotesQueryParam,
} from "./engineering-field-notes-csv";
import { EngineeringFieldNotesPage } from "./EngineeringFieldNotesPage";
import { openMoreItem } from "./engineering-page-test-helpers";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(cleanup);

describe("EngineeringFieldNotesPage CSV & URL filter", () => {
  it("parses category/query params and builds formula-safe UTF-8 BOM CSV", () => {
    expect(parseFieldNotesCategoryParam("workers-pwa")).toBe("workers-pwa");
    expect(parseFieldNotesCategoryParam("invalid")).toBe("all");
    expect(parseFieldNotesQueryParam("OPFS")).toBe("OPFS");

    const injected = [
      {
        ...ENGINEERING_FIELD_NOTES[0]!,
        title: { ko: "=WORKER()", en: "@WORKER()" },
      },
    ];
    const csv = buildEngineeringFieldNotesCsv(injected, "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=WORKER()");
  });

  it("hydrates ?category=workers-pwa and keeps copy·CSV in the more menu", () => {
    render(
      <MemoryRouter initialEntries={["/about/technology/field-notes?category=workers-pwa"]}>
        <EngineeringFieldNotesPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("button", { name: /Worker · PWA/ }).getAttribute("aria-pressed")).toBe("true");
    expect(openMoreItem("주소 복사")).toBeTruthy();
    expect(openMoreItem("CSV 받기")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: /^전체\s*\d*$/ }));
    expect(screen.getByRole("button", { name: /^전체\s*\d*$/ }).getAttribute("aria-pressed")).toBe("true");
  });
});
