// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ShowcasePage } from "../ShowcasePage";
import { buildShowcaseViewSpecCsv } from "./showcase-view-csv";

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

  it("현재 탐색 주소를 변조 없이 복사하고 탐색 조건 CSV를 내려받는다", () => {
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

    const copyBtn = screen.getByTestId("showcase-copy-view-link");
    const csvBtn = screen.getByTestId("showcase-export-spec-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(csvBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    expect(screen.getByTestId("showcase-loc").textContent).toBe("/showcase?tag=romance&sort=likes");
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/showcase?tag=romance&sort=likes");
    expect(copyBtn.textContent).toContain("주소 복사됨");

    fireEvent.click(csvBtn);
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
