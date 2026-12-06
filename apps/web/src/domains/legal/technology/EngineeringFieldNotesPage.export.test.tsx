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

  it("hydrates ?category=workers-pwa and provides 44px controls", () => {
    render(
      <MemoryRouter initialEntries={["/about/technology/field-notes?category=workers-pwa"]}>
        <EngineeringFieldNotesPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("button", { name: /Worker · PWA/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("field-notes-copy-link").className).toContain("min-h-11");
    expect(screen.getByTestId("field-notes-export-csv").className).toContain("min-h-11");

    fireEvent.click(screen.getByRole("button", { name: /^전체$/ }));
    expect(screen.getByRole("button", { name: /^전체$/ }).getAttribute("aria-pressed")).toBe("true");
  });
});
