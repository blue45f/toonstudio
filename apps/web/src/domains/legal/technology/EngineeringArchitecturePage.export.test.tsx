// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildEngineeringArchitectureCsv,
  parseArchitectureQueryParam,
} from "./engineering-architecture-csv";
import { ARCHITECTURE_GUIDE_SECTIONS } from "./engineering-architecture-guide-content";
import { EngineeringArchitecturePage } from "./EngineeringArchitecturePage";
import { openMoreItem } from "./engineering-page-test-helpers";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("./engineering-atlas-content", () => ({
  ENGINEERING_ATLAS_ENTRIES: [],
}));

afterEach(cleanup);

describe("EngineeringArchitecturePage CSV & URL filter", () => {
  it("parses query param and builds formula-safe UTF-8 BOM CSV", () => {
    expect(parseArchitectureQueryParam("  OPFS  ")).toBe("OPFS");
    expect(parseArchitectureQueryParam(null)).toBe("");

    const injected = [
      {
        ...ARCHITECTURE_GUIDE_SECTIONS[0]!,
        title: { ko: "=ARCH()", en: "@ARCH()" },
      },
    ];
    const csv = buildEngineeringArchitectureCsv(injected, "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=ARCH()");
  });

  it("hydrates ?q= to the matching sections and restores every section when cleared", () => {
    const targetTitle = ARCHITECTURE_GUIDE_SECTIONS[0]!.title.ko;
    const { container } = render(
      <MemoryRouter initialEntries={[`/about/technology/architecture?q=${encodeURIComponent(targetTitle)}`]}>
        <EngineeringArchitecturePage />
      </MemoryRouter>,
    );

    expect(openMoreItem("주소 복사")).toBeTruthy();
    expect(openMoreItem("CSV 받기")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    const sections = () => [...container.querySelectorAll("#engineering-architecture-body section[id]")].map((element) => element.id);
    expect(sections()).toContain(ARCHITECTURE_GUIDE_SECTIONS[0]!.id);
    expect(sections().length).toBeLessThan(ARCHITECTURE_GUIDE_SECTIONS.length);
    expect(container.querySelector(`#${ARCHITECTURE_GUIDE_SECTIONS[0]!.id} details`)?.hasAttribute("open")).toBe(true);

    fireEvent.change(screen.getByTestId("architecture-map-search"), { target: { value: "" } });
    expect((screen.getByTestId("architecture-map-search") as HTMLInputElement).value).toBe("");
    expect(sections()).toEqual(ARCHITECTURE_GUIDE_SECTIONS.map((section) => section.id));
  });
});
