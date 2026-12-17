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

async function openMoreItem(name: string | RegExp) {
  const more = screen.getByRole("button", { name: "더보기" });
  fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(more);
  return screen.findByRole("menuitem", { name });
}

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

  it("filters explore resources via ?q= and keeps copy·CSV in the more menu", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about?q=아키텍처"]}>
        <AboutPage />
      </MemoryRouter>,
    );

    const details = container.querySelector("details.about-overview__resources");
    expect(details?.hasAttribute("open")).toBe(true);
    expect(details?.querySelectorAll("a")).toHaveLength(1);
    expect(await openMoreItem("소개 주소 복사")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "서비스 구성 CSV" })).toBeTruthy();

    fireEvent.change(screen.getByTestId("about-resource-search"), { target: { value: "" } });
    expect(details?.hasAttribute("open")).toBe(false);
    expect(details?.querySelectorAll("a")).toHaveLength(11);
  });
});
