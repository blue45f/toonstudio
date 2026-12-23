// @vitest-environment jsdom
/**
 * 제공처별 검색 진입 계약: 장면·짧은 제목·검색만 먼저 두고, 소개·출처 이미지는 그림 귀퉁이 단추에서 찾는다.
 * 경로별 제목·제공처 정체성·허브 복귀·접근 방식과 기존 검색 동작을 보존한다.
 * 실제 화면 높이와 접힌 영역의 가시성은 통합 번들 브라우저 검증에서 확인한다.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AmbientCgPage,
  GoogleFontsPage,
  MetWeatherPage,
  OpenDataAmbientCgPage,
  OpenDataDplaPage,
  OpenDataEuropeanaPage,
  OpenDataGbifPage,
  OpenDataInternetArchivePage,
  OpenDataKheritagePage,
  OpenDataKoreanPage,
  OpenDataMusicBrainzPage,
  OpenDataNasaPage,
  OpenDataNeisPage,
  OpenDataSmithsonianPage,
  OpenDataTourApiPage,
  OpenDataVamPage,
  OpenDataWikimediaPage,
  ResourceSearchPage,
  RijksmuseumPage,
} from "./ResourceSearchPage";
import { isIntroShown, openIntro } from "./scene-test-helpers";

const request = vi.fn<typeof fetch>();

function routeFetch(input: RequestInfo | URL): Promise<Response> {
  const url = String(input);
  if (url.includes("/api/creator-resources/providers")) return Promise.resolve(Response.json([]));
  const parsed = new URL(url, "https://local.test");
  const provider = parsed.searchParams.get("provider") ?? "";
  return Promise.resolve(Response.json({
    provider, page: 1, status: "not_configured", items: [], hasMore: false,
    message: "API 연결 대기", fetchedAt: "2026-10-10T00:00:00.000Z",
  }));
}

beforeEach(() => {
  localStorage.clear();
  request.mockReset().mockImplementation(routeFetch);
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), {
    locks: { request: async (_key: string, _options: unknown, operation: () => unknown) => operation() },
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("공개 데이터 상세 무대 파일럿 (웨이브 15 — 전파 후에도 유지)", () => {
  it("NASA 상세는 다시 열 수 있고 검색을 첫 행동으로 제공한다", async () => {
    const { container } = render(<MemoryRouter initialEntries={["/research/open-data/nasa"]}><OpenDataNasaPage /></MemoryRouter>);
    // 기본 전폭 머리말 대신 검색과 제공처 맥락을 한 영역에 둔다.
    expect(container.querySelectorAll(".scene-head")).toHaveLength(1);
    const stage = screen.getByRole("region", { name: "공개 데이터 제공처 소개" });
    const info = stage.querySelector<HTMLElement>("[data-resource-source-info]");
    expect(isIntroShown(info)).toBe(false);
    await openIntro();
    expect(isIntroShown(info)).toBe(true);
    // 제공처 표지는 소개에서 다시 볼 수 있고 결과 썸네일과 구분한다.
    const art = info?.querySelector<HTMLImageElement>("img");
    expect(art?.getAttribute("src")).toBe("/brand/research-sources-20261008/nasa.webp");
    // 제목·한 줄 정체성·소개가 무대 안에 있다.
    expect(stage.contains(screen.getByRole("heading", { level: 1, name: "우주 자료" }))).toBe(true);
    expect(info?.textContent).toContain("NASA가 공개한 행성·성운·우주선 이미지 자료실이에요");
    expect(info?.textContent).toContain("가입·키 없이 즉시 검색");
    // 허브로 돌아가는 동선과 공식 사이트 행동이 무대 안에 있다.
    expect(info?.querySelector('a[href="/research/open-data"]')).toBeTruthy();
    expect(screen.getByRole("link", { name: "공식 사이트 열기" }).getAttribute("href")).toBe("https://images.nasa.gov/");
    // 본문 기능(검색 폼·추천 키워드)은 무대 아래 그대로다.
    fireEvent.focus(screen.getByRole("searchbox"));
    expect(await screen.findByRole("button", { name: "nebula" })).toBeTruthy();
  });

  it("GBIF 파일럿 상세도 같은 문법으로 생물 장면 무대를 쓴다", async () => {
    const { container } = render(<MemoryRouter initialEntries={["/research/open-data/gbif"]}><OpenDataGbifPage /></MemoryRouter>);
    expect(container.querySelectorAll(".scene-head")).toHaveLength(1);
    const stage = screen.getByRole("region", { name: "공개 데이터 제공처 소개" });
    const info = stage.querySelector<HTMLElement>("[data-resource-source-info]");
    expect(isIntroShown(info)).toBe(false);
    await openIntro();
    expect(isIntroShown(info)).toBe(true);
    expect(info?.querySelector<HTMLImageElement>("img")?.getAttribute("src")).toBe("/brand/research-sources-20261008/gbif.webp");
    expect(stage.contains(screen.getByRole("heading", { level: 1, name: "생물·크리처" }))).toBe(true);
    expect(info?.textContent).toContain("전 세계 생물종 관찰 기록과 사진으로 크리처의 근거를 찾아요");
  });

  it("파일럿이 아닌 기본 래퍼는 같은 머리를 쓰되 소속 소개를 붙이지 않는다", () => {
    const { container } = render(<MemoryRouter initialEntries={["/research/open-data/kheritage"]}><ResourceSearchPage provider="kheritage" /></MemoryRouter>);
    expect(container.querySelectorAll(".scene-head")).toHaveLength(1);
    expect(screen.queryByRole("region", { name: "공개 데이터 제공처 소개" })).toBeNull();
  });
});

describe("공개 데이터 상세 무대 전파 (웨이브 16)", () => {
  // 장면 보유 제공처 10곳 — 상세 래퍼가 파일럿과 같은 문법으로 무대를 쓴다.
  const rolloutCases = [
    { provider: "vam", page: <OpenDataVamPage />, path: "/research/open-data/vam", title: "패션·디자인", scene: "vam", keyless: true },
    { provider: "musicbrainz", page: <OpenDataMusicBrainzPage />, path: "/research/open-data/musicbrainz", title: "음악가 찾기", scene: "musicbrainz", keyless: true },
    { provider: "internetarchive", page: <OpenDataInternetArchivePage />, path: "/research/open-data/internetarchive", title: "옛 자료", scene: "internetarchive", keyless: true },
    { provider: "smithsonian", page: <OpenDataSmithsonianPage />, path: "/research/open-data/smithsonian", title: "스미스소니언", scene: "smithsonian", keyless: false },
    { provider: "europeana", page: <OpenDataEuropeanaPage />, path: "/research/open-data/europeana", title: "유럽 유산", scene: "europeana", keyless: false },
    { provider: "dpla", page: <OpenDataDplaPage />, path: "/research/open-data/dpla", title: "미국 역사", scene: "dpla", keyless: false },
    { provider: "kheritage", page: <OpenDataKheritagePage />, path: "/research/open-data/kheritage", title: "국가유산", scene: "kheritage", keyless: true },
    { provider: "tourapi", page: <OpenDataTourApiPage />, path: "/research/open-data/tourapi", title: "한국 장소", scene: "tourapi", keyless: false },
    { provider: "korean", page: <OpenDataKoreanPage />, path: "/research/open-data/korean", title: "우리말 사전", scene: "korean", keyless: false },
    { provider: "wikimedia", page: <OpenDataWikimediaPage />, path: "/research/open-data/wikimedia", title: "백과 관심도", scene: "wikimedia", keyless: true },
  ] as const;

  it.each(rolloutCases)("$provider 상세는 장면 무대가 머리를 이루고 제목이 무대에 종속된다", async ({ page, path, title, scene, keyless }) => {
    const { container } = render(<MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>);
    expect(container.querySelectorAll(".scene-head")).toHaveLength(1);
    const stage = screen.getByRole("region", { name: "공개 데이터 제공처 소개" });
    const info = stage.querySelector<HTMLElement>("[data-resource-source-info]");
    expect(isIntroShown(info)).toBe(false);
    await openIntro();
    expect(isIntroShown(info)).toBe(true);
    expect(info?.querySelector<HTMLImageElement>("img")?.getAttribute("src")).toBe(`/brand/research-sources-20261008/${scene}.webp`);
    expect(stage.contains(screen.getByRole("heading", { level: 1, name: title }))).toBe(true);
    expect(info?.textContent).toContain(keyless ? "가입·키 없이 즉시 검색" : "무료 서버 키 연결형");
    expect(info?.querySelector('a[href="/research/open-data"]')).toBeTruthy();
  });

});

describe("공개 데이터 상세 무대 완결 (웨이브 17 — 전용 장면 제작으로 마지막 2곳 합류)", () => {
  it("ambientCG 상세는 전용 장면 무대가 머리를 이루고 제목이 무대에 종속된다", async () => {
    const { container } = render(<MemoryRouter initialEntries={["/research/open-data/ambientcg"]}><OpenDataAmbientCgPage /></MemoryRouter>);
    expect(container.querySelectorAll(".scene-head")).toHaveLength(1);
    const stage = screen.getByRole("region", { name: "공개 데이터 제공처 소개" });
    const info = stage.querySelector<HTMLElement>("[data-resource-source-info]");
    expect(isIntroShown(info)).toBe(false);
    await openIntro();
    expect(isIntroShown(info)).toBe(true);
    expect(info?.querySelector<HTMLImageElement>("img")?.getAttribute("src")).toBe("/brand/research-sources-20261008/ambientcg.webp");
    expect(stage.contains(screen.getByRole("heading", { level: 1, name: "재질·3D 소재" }))).toBe(true);
    expect(info?.textContent).toContain("CC0 PBR 재질과 3D 소재를 공개하는 라이브러리예요");
    expect(info?.textContent).toContain("가입·키 없이 즉시 검색");
    expect(info?.querySelector('a[href="/research/open-data"]')).toBeTruthy();
  });

  it("NEIS 상세는 전용 장면 무대가 머리를 이루고 제목이 무대에 종속된다", async () => {
    const { container } = render(<MemoryRouter initialEntries={["/research/open-data/neis"]}><OpenDataNeisPage /></MemoryRouter>);
    expect(container.querySelectorAll(".scene-head")).toHaveLength(1);
    const stage = screen.getByRole("region", { name: "공개 데이터 제공처 소개" });
    const info = stage.querySelector<HTMLElement>("[data-resource-source-info]");
    expect(isIntroShown(info)).toBe(false);
    await openIntro();
    expect(isIntroShown(info)).toBe(true);
    expect(info?.querySelector<HTMLImageElement>("img")?.getAttribute("src")).toBe("/brand/research-sources-20261008/neis.webp");
    expect(stage.contains(screen.getByRole("heading", { level: 1, name: "학교 배경" }))).toBe(true);
    expect(info?.textContent).toContain("전국 학교의 기본정보를 모은 교육 행정 데이터예요");
    expect(info?.textContent).toContain("무료 서버 키 연결형");
    expect(info?.querySelector('a[href="/research/open-data"]')).toBeTruthy();
  });

  it("같은 제공처의 별칭 경로는 무대 없이 같은 머리를 쓰되 소속 소개를 붙이지 않는다", () => {
    const { container } = render(<MemoryRouter initialEntries={["/research/material-assets"]}><AmbientCgPage /></MemoryRouter>);
    expect(container.querySelectorAll(".scene-head")).toHaveLength(1);
    expect(screen.queryByRole("region", { name: "공개 데이터 제공처 소개" })).toBeNull();
  });
});

describe("전용 경로 무대 적용 (웨이브 19 — 무대 골격 일반화)", () => {
  // 상세 라우트가 없는 전용 경로 2곳은 일반화 슬롯으로 자기 소속(리서치
  // 데스크)과 실제 접근 방식을 넘겨 같은 골격을 쓴다. 상세 기본값 계약은
  // 위 describe들이 그대로 고정한다.
  it("rijksmuseum 전용 경로는 데스크 소속 무대를 쓰고 접근 칩이 실제(키 없음)와 정합한다", async () => {
    const { container } = render(<MemoryRouter initialEntries={["/research/rijksmuseum"]}><RijksmuseumPage /></MemoryRouter>);
    expect(container.querySelectorAll(".scene-head")).toHaveLength(1);
    const stage = screen.getByRole("region", { name: "자료 제공처 소개" });
    const info = stage.querySelector<HTMLElement>("[data-resource-source-info]");
    expect(isIntroShown(info)).toBe(false);
    await openIntro();
    expect(isIntroShown(info)).toBe(true);
    expect(info?.querySelector<HTMLImageElement>("img")?.getAttribute("src")).toBe("/brand/research-sources-20261008/rijksmuseum.webp");
    expect(stage.contains(screen.getByRole("heading", { level: 1, name: "명화 고증" }))).toBe(true);
    expect(info?.textContent).toContain("가입·키 없이 즉시 검색");
    expect(info?.querySelector('a[href="/research"]')).toBeTruthy();
    expect(stage.querySelector('a[href="/research/open-data"]')).toBeNull();
  });

  it("fonts 전용 경로는 데스크 소속 무대를 쓰고 접근 칩이 서버 인증키형과 정합한다", async () => {
    const { container } = render(<MemoryRouter initialEntries={["/research/fonts"]}><GoogleFontsPage /></MemoryRouter>);
    expect(container.querySelectorAll(".scene-head")).toHaveLength(1);
    const stage = screen.getByRole("region", { name: "자료 제공처 소개" });
    const info = stage.querySelector<HTMLElement>("[data-resource-source-info]");
    expect(isIntroShown(info)).toBe(false);
    await openIntro();
    expect(isIntroShown(info)).toBe(true);
    expect(info?.querySelector<HTMLImageElement>("img")?.getAttribute("src")).toBe("/brand/research-sources-20261008/googlefonts.webp");
    expect(stage.contains(screen.getByRole("heading", { level: 1, name: "글꼴 찾기" }))).toBe(true);
    expect(info?.textContent).toContain("무료 서버 키 연결형");
    expect(info?.querySelector('a[href="/research"]')).toBeTruthy();
    expect(stage.querySelector('a[href="/research/open-data"]')).toBeNull();
  });

  it("weather-light 전용 경로는 보류 판정대로 무대 없이 같은 머리를 쓰되 소속 소개를 붙이지 않는다", () => {
    const { container } = render(<MemoryRouter initialEntries={["/research/weather-light"]}><MetWeatherPage /></MemoryRouter>);
    expect(container.querySelectorAll(".scene-head")).toHaveLength(1);
    expect(screen.queryByRole("region", { name: "자료 제공처 소개" })).toBeNull();
    expect(screen.queryByRole("region", { name: "공개 데이터 제공처 소개" })).toBeNull();
  });
});
