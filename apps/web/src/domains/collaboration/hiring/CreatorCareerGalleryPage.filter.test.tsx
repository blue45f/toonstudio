// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CreatorCareerGalleryPage } from "./CreatorCareerGalleryPage";
import { buildCareerGalleryCsv } from "./career-gallery-csv";
import type { CreatorCareerPublic } from "../../../../../../packages/contracts/src/creator-hiring";

const getMock = vi.fn();
vi.mock("@/platform/api", () => ({
  api: { get: (...args: unknown[]) => getMock(...args) },
  getApiErrorMessage: async () => "전시를 불러오지 못했어요.",
}));

const summariesMock = vi.fn(() => ({}));
vi.mock("./use-career-public-confirmations", () => ({
  useCareerPublicConfirmations: () => summariesMock(),
}));

function makeCareerItem(id: string, role: CreatorCareerPublic["role"], title: string): CreatorCareerPublic {
  return {
    id,
    displayName: "달필",
    title,
    role,
    startMonth: "2025-01",
    endMonth: null,
    episodeFrom: 1,
    episodeTo: 12,
    scope: "본편 선화 전담",
    contribution: "전 회차 선화를 맡았어요.",
    portfolioUrl: "/portfolio/dalpil",
    coverImageUrl: null,
    proof: "self-declared",
  };
}

function RouteProbe() {
  const location = useLocation();
  return <output data-testid="career-route">{`${location.pathname}${location.search}`}</output>;
}

beforeEach(() => {
  getMock.mockReset();
  summariesMock.mockReset();
  summariesMock.mockReturnValue({ c1: { careerId: "c1" } });
  getMock.mockResolvedValue([
    makeCareerItem("c1", "lineart", "달빛 기사단"),
    makeCareerItem("c2", "story", "별하늘 연대기"),
  ]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CreatorCareerGalleryPage URL 검색·역할 필터 및 커리어 CSV", () => {
  it("buildCareerGalleryCsv가 UTF-8 BOM과 수식 인젝션 방어를 적용한다", () => {
    const csv = buildCareerGalleryCsv(
      [{ ...makeCareerItem("c1", "lineart", "=SUM(1,2)"), displayName: "@위험작가" }],
      new Set(["c1"]),
    );

    expect(csv.startsWith("\uFEFFid,displayName,title,role,startMonth")).toBe(true);
    expect(csv).toContain(`c1,'@위험작가,"'=SUM(1,2)",lineart,2025-01,ongoing,1~12,true,/portfolio/dalpil`);
  });

  it("진행 중인 작업만 표시하고 공백으로 구분한 검색어를 작가와 작업 범위에서 함께 찾는다", async () => {
    getMock.mockResolvedValue([
      makeCareerItem("c1", "lineart", "달빛 기사단"),
      { ...makeCareerItem("c2", "story", "별하늘 연대기"), endMonth: "2025-06" },
    ]);
    render(
      <MemoryRouter initialEntries={["/collaborate/gallery?from=studio"]}>
        <CreatorCareerGalleryPage />
        <RouteProbe />
      </MemoryRouter>,
    );
    await screen.findByText("별하늘 연대기");
    fireEvent.click(screen.getByRole("checkbox", { name: "진행 중인 작업만" }));
    expect(screen.getByTestId("career-route").textContent).toBe("/collaborate/gallery?from=studio&ongoing=1");
    expect(screen.queryByText("별하늘 연대기")).toBeNull();
    fireEvent.change(screen.getByTestId("career-gallery-search"), { target: { value: "전담 달필" } });
    expect(screen.getByText("달빛 기사단")).toBeTruthy();
    expect(screen.getByTestId("career-gallery-proof-bar").closest("details")?.open).toBe(false);
  });

  it("역할·검색어 URL 파라미터로 전시 카드를 필터링하고 커리어 CSV를 내려받는다", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:career-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/collaborate/career"]}>
        <CreatorCareerGalleryPage />
        <RouteProbe />
      </MemoryRouter>,
    );

    expect(await screen.findByText("달빛 기사단")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /선화 1/ }));
    expect(screen.getByTestId("career-route").textContent).toBe("/collaborate/career?role=lineart");

    const searchInput = screen.getByTestId("career-gallery-search");
    fireEvent.change(searchInput, { target: { value: "없는작품" } });
    expect(screen.getByText("이 역할로 공개된 포트폴리오가 아직 없어요.")).toBeTruthy();
    const emptyExport = screen.getByTestId<HTMLButtonElement>("career-gallery-export-csv");
    expect(emptyExport.disabled).toBe(true);
    fireEvent.click(emptyExport);
    expect(createObjectUrlSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("career-gallery-filter-reset"));
    expect(screen.getByTestId("career-route").textContent).toBe("/collaborate/career");
    expect(screen.getByText("별하늘 연대기")).toBeTruthy();

    const csvBtn = screen.getByTestId("career-gallery-export-csv");
    expect(csvBtn.className).toContain("min-h-11");
    fireEvent.click(csvBtn);
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
