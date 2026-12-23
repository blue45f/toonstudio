// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ShowcasePage } from "../workspace/ShowcasePage";
import { buildShowcaseViewSpecCsv } from "./showcase-view-csv";

import { useToastStore } from "@/shared/lib/toast-store";

const creatorClient = vi.hoisted(() => ({
  listWorks: vi.fn(),
  listSeries: vi.fn(),
  listFollowingFeed: vi.fn(),
  listChallenges: vi.fn(),
  createSeries: vi.fn(),
}));

vi.mock("@/platform/creator-client", () => ({
  ...creatorClient,
  challengeDday: () => null,
  updateSeries: vi.fn(),
}));

vi.mock("@/shared/components/spatial-campus/CampusObjectSource", () => ({ CampusObjectSource: () => null }));
vi.mock("@/shared/components/public-creative", () => ({ CreativeJourneyLinks: () => null }));

function RouteProbe() {
  const location = useLocation();
  return <output data-testid="showcase-loc">{`${location.pathname}${location.search}`}</output>;
}

function choose(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

beforeEach(() => {
  creatorClient.listWorks.mockResolvedValue([]);
  creatorClient.listSeries.mockResolvedValue([]);
  creatorClient.listFollowingFeed.mockResolvedValue([]);
  creatorClient.listChallenges.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ShowcasePage 현재 보기 주소 복사 및 탐색 조건 CSV 내보내기", () => {
  it("buildShowcaseViewSpecCsv가 UTF-8 BOM과 수식 인젝션 방어를 적용한다", () => {
    const csv = buildShowcaseViewSpecCsv({
      exportedAt: "2026-12-06T00:00:00.000Z",
      tab: "works",
      sort: "likes",
      contentType: "all",
      tag: "=로맨스",
      searchText: "@위험검색어",
    });

    expect(csv.startsWith("\uFEFFsection,key,value,detail\r\n")).toBe(true);
    expect(csv).toContain("filter,tag,'=로맨스,");
    expect(csv).toContain("filter,searchText,'@위험검색어,");
    expect(csv).toContain("track,");
  });

  it("현재 탐색 주소를 변조 없이 복사하고 탐색 조건 CSV를 내려받는다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:showcase-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/showcase?tag=romance&sort=likes"]}>
        <ShowcasePage />
        <RouteProbe />
      </MemoryRouter>,
    );

    choose("보기 주소 복사");
    expect(screen.getByTestId("showcase-loc").textContent).toBe("/showcase?tag=romance&sort=likes");
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/showcase?tag=romance&sort=likes");
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "보기 주소를 복사했어요", tone: "success" }));

    choose("탐색 조건 CSV");
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
  it.each(["missing", "rejected"])("offers manual copy when clipboard is %s", async (mode) => {
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    try {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: mode === "missing" ? undefined : { writeText: vi.fn().mockRejectedValue(new Error("Denied")) },
      });
      render(<MemoryRouter initialEntries={["/showcase"]}><ShowcasePage /></MemoryRouter>);
      choose("보기 주소 복사");
      await waitFor(() => expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "주소창에서 직접 복사해 주세요", tone: "error" }));
    } finally {
      if (original) Object.defineProperty(navigator, "clipboard", original);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

});
