// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import {
  buildSitemapHubCsv,
  parseSitemapHubGroupParam,
  parseSitemapHubQueryParam,
} from "./sitemap-hub-csv";
import { SitemapPage } from "./SitemapPage";

afterEach(cleanup);

describe("SitemapPage CSV & URL filter sync", () => {
  it("parses hub query/group params and neutralizes CSV formula prefixes", () => {
    expect(parseSitemapHubQueryParam("ㅁㅍㅅ")).toBe("ㅁㅍㅅ");
    expect(parseSitemapHubGroupParam("create", ["create", "publish"])).toBe("create");
    expect(parseSitemapHubGroupParam("invalid", ["create", "publish"])).toBe("all");

    const csv = buildSitemapHubCsv(
      [{ groupTitle: "만들기", title: "=BRUSH()", description: "@DESC", href: "/studio" }],
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=BRUSH()");
    expect(csv).toContain("'@DESC");
  });

  it("hydrates ?q= and ?group= without triggering legacy /sitemap/all redirect", () => {
    render(
      <MemoryRouter initialEntries={["/sitemap?q=ㅁㅍㅅ&group=create"]}>
        <Routes>
          <Route path="/sitemap" element={<SitemapPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const input = screen.getByTestId("sitemap-inline-search") as HTMLInputElement;
    expect(input.value).toBe("ㅁㅍㅅ");
    expect(screen.getByTestId("sitemap-hub-copy-link").className).toContain("min-h-11");
    expect(screen.getByTestId("sitemap-hub-export-csv").className).toContain("min-h-11");

    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("");
  });
});
