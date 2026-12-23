// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CollaborationHubPage } from "./CollaborationHubPage";
import {
  buildCollaborationCreatorsCsv,
  buildCollaborationProposalsCsv,
  filterPublicCreators,
  parseCollaborationTypeFilter,
} from "./collaboration-hub-csv";

const mocks = vi.hoisted(() => ({
  userId: null as string | null,
  apiGet: vi.fn(),
}));

vi.mock("@/platform/api", () => ({
  api: {
    get: mocks.apiGet,
    put: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
  getApiErrorMessage: async (_cause: unknown, fallback: string) => fallback,
}));

vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: { userId: string | null }) => unknown) =>
    selector({ userId: mocks.userId }),
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
}));

const CREATORS = [
  {
    userId: "u1",
    name: "별작가",
    avatar: null,
    acceptedTypes: ["goods" as const],
    acceptUnverified: true,
    note: "굿즈·문구 협업 환영합니다.",
  },
  {
    userId: "u2",
    name: "해달작가",
    avatar: null,
    acceptedTypes: ["animation" as const, "game" as const],
    acceptUnverified: false,
    note: "=애니메이션 및 게임 판권 문의",
  },
];

const INBOX_PROPOSALS = [
  {
    id: "prop-1",
    senderId: "biz-1",
    targetCreatorId: "me",
    type: "goods" as const,
    organization: "@스타스튜디오",
    contactEmail: "contact@example.org",
    senderVerificationStatus: "verified" as const,
    title: "=봄 시즌 키링 협업",
    summary: "한정판 아크릴 굿즈 제작 제안입니다.",
    budgetMinWon: 3000000,
    budgetMaxWon: 5000000,
    currency: "KRW",
    territories: ["대한민국"],
    exclusive: false,
    durationMonths: 12,
    projectUrl: "",
    rightsRequested: ["상품화권"],
    status: "new" as const,
    createdAt: "2026-09-10T09:00:00.000Z",
  },
];

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="collab-location">{location.pathname}{location.search}</output>;
}

function renderHub(initialEntry = "/ecosystem/collaboration") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <CollaborationHubPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.userId = null;
  mocks.apiGet.mockImplementation(async (url: string) => {
    if (url === "/creator-ecosystem/collaboration/creators") return { items: CREATORS };
    if (url.endsWith("/me/preferences")) {
      return { item: { discoverable: true, acceptedTypes: ["goods"], acceptUnverified: false, note: "" } };
    }
    if (url.endsWith("/me/business-profile")) return { item: null };
    if (url.endsWith("/me/inbox")) return { items: INBOX_PROPOSALS };
    if (url.endsWith("/me/sent")) return { items: [] };
    throw new Error(`unexpected url: ${url}`);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
}

function chooseScreen(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: /협업 작업$/u }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

describe("협업 허브 필터 및 CSV 내보내기", () => {
  it("UTF-8 BOM과 수식 주입 방지 접두사를 붙여 공개 작가·제안 CSV를 생성한다", () => {
    const creatorsCsv = buildCollaborationCreatorsCsv(CREATORS);
    expect(creatorsCsv.startsWith("\uFEFF작가ID,작가명,수용제안유형,미인증제안허용,협업메모\r\n")).toBe(true);
    expect(creatorsCsv).toContain("'=애니메이션 및 게임 판권 문의");

    const proposalsCsv = buildCollaborationProposalsCsv(INBOX_PROPOSALS, "inbox");
    expect(proposalsCsv.startsWith("\uFEFF구분,제안ID,유형,제목,조직,")).toBe(true);
    expect(proposalsCsv).toContain("'=봄 시즌 키링 협업");
    expect(proposalsCsv).toContain("'@스타스튜디오");

    expect(parseCollaborationTypeFilter("game")).toBe("game");
    expect(parseCollaborationTypeFilter("unknown")).toBe("all");
    expect(filterPublicCreators(CREATORS, "해달", "game")).toHaveLength(1);
  });

  it("URL 쿼리로 공개 작가 검색·유형 필터를 동기화하고 초기화한다", async () => {
    renderHub("/ecosystem/collaboration?collabType=animation");
    expect(await screen.findByText("해달작가")).toBeTruthy();
    expect(screen.queryByText("별작가")).toBeNull();

    const searchInput = screen.getByRole("searchbox", { name: "협업 작가 검색" });
    fireEvent.change(searchInput, { target: { value: "없는이름" } });
    expect(screen.getByText(/일치하는 공개 작가가 없어요/)).toBeTruthy();
    openMore();
    expect(screen.getByRole("menuitem", { name: "공개 작가 CSV" }).getAttribute("aria-disabled")).toBe("true");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: "필터 초기화" }));
    expect(screen.getByText("별작가")).toBeTruthy();
    expect(screen.getByText("해달작가")).toBeTruthy();
    expect(screen.getByTestId("collab-location").textContent).toBe("/ecosystem/collaboration");
  });

  it("공개 작가 CSV와 받은 제안 CSV 다운로드를 실행한다", async () => {
    mocks.userId = "me";
    const createUrl = vi.fn(() => "blob:collab-csv");
    const revokeUrl = vi.fn();
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = revokeUrl;
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    renderHub("/ecosystem/collaboration");
    expect(await screen.findByText("별작가")).toBeTruthy();

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "공개 작가 CSV" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "toonstudio-collaboration-creators.csv");

    chooseScreen("받은 제안");
    await waitFor(() => expect(screen.getByText("=봄 시즌 키링 협업")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "받은 제안 CSV" }));
    expect(createUrl).toHaveBeenCalledTimes(2);
    expect(anchorClick.mock.instances[1]).toHaveProperty("download", "toonstudio-collaboration-inbox.csv");
  });
});
