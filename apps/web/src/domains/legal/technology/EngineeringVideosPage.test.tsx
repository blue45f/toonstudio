// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineeringVideosPage } from "./EngineeringVideosPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(cleanup);

describe("EngineeringVideosPage 첫 화면", () => {
  it("실제 영상을 먼저 보이고 핵심 요약을 소개에 보여준다", () => {
    render(
      <MemoryRouter initialEntries={["/about/technology/videos"]}>
        <EngineeringVideosPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "영상" })).toBeTruthy();
    expect(document.querySelector("video source[src='/brand/toonstudio-product-tour.mp4']")).toBeTruthy();
    expect(screen.getByRole("link", { name: "제품 투어" }).getAttribute("href")).toBe("/product-tour");
    expect(screen.getByRole("heading", { level: 2, name: /핵심 요약|Key summary/u })).toBeTruthy();
  });
});
