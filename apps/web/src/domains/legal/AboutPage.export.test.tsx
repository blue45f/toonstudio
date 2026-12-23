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

  it("filters explore resources via ?q= and keeps copy/CSV in the more menu", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about?q=아키텍처"]}>
        <AboutPage />
      </MemoryRouter>,
    );

    const details = container.querySelector("details.about-overview__resources");
    expect(details?.hasAttribute("open")).toBe(true);
    expect(details?.querySelectorAll(".about-overview__resource-links a")).toHaveLength(1);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "소개 주소 복사" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "서비스 구성 CSV" })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    fireEvent.change(screen.getByTestId("about-resource-search"), { target: { value: "" } });
    // 검색칸이 접기 안에 있으므로, 검색어를 지워도 쓰던 칸이 사라지지 않는다.
    expect(details?.hasAttribute("open")).toBe(true);
    expect(details?.querySelectorAll(".about-overview__resource-links a")).toHaveLength(11);
    cleanup();

    const plain = render(<MemoryRouter initialEntries={["/about"]}><AboutPage /></MemoryRouter>);
    expect(plain.container.querySelector("details.about-overview__resources")?.hasAttribute("open")).toBe(false);
  });
});
