// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

  it("형식을 고르고 풀어도 펼친 접기와 누른 단추가 그대로 남는다", () => {
    render(
      <MemoryRouter initialEntries={["/about/technology/videos"]}>
        <EngineeringVideosPage />
      </MemoryRouter>,
    );

    const fold = document.querySelector<HTMLDetailsElement>("#film-formats details");
    const button = fold?.querySelector<HTMLButtonElement>("button[aria-pressed]");
    if (!fold || !button) throw new Error("영상 형식 접기 누락");
    fold.open = true;
    for (const pressed of ["true", "false"]) {
      fireEvent.click(button);
      expect(button.isConnected).toBe(true);
      expect(button.getAttribute("aria-pressed")).toBe(pressed);
      expect(fold.open).toBe(true);
    }
  });
});
