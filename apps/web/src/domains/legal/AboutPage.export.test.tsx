// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildAboutOverviewCsv,
  parseAboutQueryParam,
  parseAboutRoleParam,
} from "./about-page-csv";
import { AboutPage } from "./AboutPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(cleanup);

describe("AboutPage CSV & URL filter", () => {
  it("parses query and role params safely", () => {
    expect(parseAboutQueryParam("  아키텍처  ")).toBe("아키텍처");
    expect(parseAboutQueryParam(null)).toBe("");
    expect(parseAboutRoleParam("/story-lab", ["/story-lab", "/studio/new"])).toBe("/story-lab");
    expect(parseAboutRoleParam("/invalid", ["/story-lab", "/studio/new"])).toBe("");
  });

  it("builds UTF-8 BOM CSV and neutralizes formula prefixes", () => {
    const csv = buildAboutOverviewCsv(
      [
        {
          category: "핵심 기능",
          title: "=SUM(1,2)",
          detail: "@CMD()",
          href: "/studio/canvas",
        },
      ],
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=SUM(1,2)");
    expect(csv).toContain("'@CMD()");
  });

  it("filters explore resources via ?q= while keeping 44px controls", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about?q=아키텍처"]}>
        <AboutPage />
      </MemoryRouter>,
    );

    const details = container.querySelector("details.about-overview__resources");
    expect(details?.hasAttribute("open")).toBe(true);
    expect(details?.querySelectorAll("a")).toHaveLength(1);
    expect(screen.getByTestId("about-copy-link").className).toContain("min-h-11");
    expect(screen.getByTestId("about-export-csv").className).toContain("min-h-11");

    fireEvent.change(screen.getByTestId("about-resource-search"), { target: { value: "" } });
    expect(details?.hasAttribute("open")).toBe(false);
    expect(details?.querySelectorAll("a")).toHaveLength(11);
  });
});
