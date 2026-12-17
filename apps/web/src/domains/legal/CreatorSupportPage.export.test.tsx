// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildCreatorSupportProjectsCsv,
  parseCreatorSupportCategoryParam,
  parseCreatorSupportQueryParam,
} from "./creator-support-csv";
import { CreatorSupportPage } from "./CreatorSupportPage";

const api = vi.hoisted(() => ({
  listCreatorSupportProjects: vi.fn(),
  getMyCreatorSupportApplication: vi.fn(),
  listMyCreatorSupportOffers: vi.fn(),
  submitCreatorSupportApplication: vi.fn(),
  submitCreatorSupportOffer: vi.fn(),
}));

vi.mock("./creator-support-api", async (original) => {
  const actual = await original<typeof import("./creator-support-api")>();
  return { ...actual, ...api };
});

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ status: "unauthenticated" }),
}));

const stableT = (key: string) => key;
vi.mock("@/shared/lib/i18n", async (original) => {
  const actual = await original<typeof import("@/shared/lib/i18n")>();
  return { ...actual, useT: () => stableT };
});

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  api.listCreatorSupportProjects.mockResolvedValue({
    items: [
      {
        id: "p1",
        category: "student",
        title: "단편 만화 제작",
        creatorName: "김작가",
        story: "학생 창작 프로젝트",
        supportNeeds: ["mentorship"],
        portfolioUrl: "",
        estimatedBudgetWon: 500000,
        monetarySupportEnabled: false,
      },
    ],
  });
});

describe("CreatorSupportPage CSV & URL filter", () => {
  it("parses category/query params and builds formula-safe UTF-8 BOM CSV", () => {
    expect(parseCreatorSupportCategoryParam("student")).toBe("student");
    expect(parseCreatorSupportCategoryParam("invalid")).toBe("");
    expect(parseCreatorSupportQueryParam("  단편  ")).toBe("단편");

    const csv = buildCreatorSupportProjectsCsv(
      [
        {
          id: "p1",
          category: "student",
          title: "=CMD()",
          creatorName: "@AUTHOR",
          story: "story",
          supportNeeds: ["mentorship"],
          portfolioUrl: "",
          estimatedBudgetWon: 100000,
          monetarySupportEnabled: false,
          createdAt: "2026-12-01T00:00:00Z",
        },
      ],
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=CMD()");
    expect(csv).toContain("'@AUTHOR");
  });

  it("hydrates ?category= and ?q= and keeps copy/CSV in the more menu", async () => {
    render(
      <MemoryRouter initialEntries={["/creator-support?category=student&q=단편"]}>
        <CreatorSupportPage />
      </MemoryRouter>,
    );

    await waitFor(() => expect(api.listCreatorSupportProjects).toHaveBeenCalledWith("student"));
    expect(await screen.findByText("단편 만화 제작")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "필터 주소 복사" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "공개 프로젝트 CSV" })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    fireEvent.change(screen.getByTestId("creator-support-search"), { target: { value: "없는제목" } });
    expect(screen.queryByText("단편 만화 제작")).toBeNull();
  });
});
