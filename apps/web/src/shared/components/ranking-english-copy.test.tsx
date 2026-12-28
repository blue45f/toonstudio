// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildRankingInsights, buildRankingReliability } from "@toonstudio/contracts/catalog/ranking-service";

import { useI18n } from "@/shared/lib/i18n";
import { PLATFORM_LIST } from "@/shared/lib/platforms";
import { explainScore, RANK_AXES, type RankedTitle } from "@/shared/lib/ranking";
import { GENRES } from "@/shared/lib/taxonomy";
import { EMPTY_TITLE_FILTERS } from "@/shared/lib/title-filters";
import type { Title } from "@/shared/lib/types";

import { RankRow } from "./rank-row";
import { RANK_AXIS_EN } from "./ranking-axis-names";
import { RankingBoard } from "./ranking-board";
import { SignalWorkbench } from "./ranking-board-signal";
import { metricFor } from "./ranking-board-utils";
import { RankingMethod } from "./ranking-method";
import { rankingSignalEn } from "./ranking-signal-copy";
import { ScoreBreakdown } from "./score-breakdown";
import { TitleFilterPanel } from "./title-filter-panel";

const boundary = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/platform/api", async (original) => ({ ...await original<typeof import("@/platform/api")>(), apiFetch: boundary.fetch, publicCatalogFetch: boundary.fetch }));
vi.mock("@/shared/seo/use-document-title", () => ({ useJsonLd: vi.fn() }));

const HANGUL = /[가-힣]/u;
const NAME = "검증 작품";
const SYNOPSIS = "합성 검증 줄거리";

function ranked(rank: number, over: Partial<Title> = {}): RankedTitle {
  return { rank, score: 100 - rank, delta: 5 - rank, title: {
    id: `t${rank}`, slug: `t${rank}`, title: `${NAME} ${rank}`, author: "테스트", type: "webtoon", genres: GENRES.slice(0, 6), tags: [],
    synopsis: SYNOPSIS, cover: ["#000000", "#ffffff"], status: "ongoing", updateDays: ["mon"], ageRating: "all", releaseYear: 2026,
    availability: PLATFORM_LIST.slice(0, 2).map((platform) => ({ platformId: platform.id, pricing: "free", url: "https://example.test" })),
    stats: { views: 1200, likes: 30, bookmarks: 20, ratingAvg: 4, ratingCount: 9, ratingDist: [0, 0, 0, 1, 0], rankDelta: 0, trendingScore: 3, completionRate: 40, bingeIndex: 12 },
    ...over,
  } as Title };
}
const items = [ranked(1), ranked(2, { status: "completed" })];

/** 화면에 보이거나 읽히는 글. 작품 이름과 줄거리는 자료라 뺀다. */
function copyOf(root: HTMLElement) {
  const spoken = [...root.querySelectorAll("[aria-label],[title]")]
    .flatMap((node) => [node.getAttribute("aria-label") ?? "", node.getAttribute("title") ?? ""]);
  return [root.textContent ?? "", ...spoken].join("\n").replaceAll(SYNOPSIS, "").replace(new RegExp(`${NAME} \\d`, "gu"), "");
}

beforeEach(() => {
  localStorage.clear();
  useI18n.setState({ lang: "en" });
  document.documentElement.lang = "en";
  boundary.fetch.mockReset();
  boundary.fetch.mockImplementation(async () => new Response(JSON.stringify({
    items,
    meta: { refreshSeconds: 300, availablePlatforms: ["naver-webtoon"], generatedAt: "2026-11-08T00:00:00Z", reliability: buildRankingReliability({ items }) },
    insights: buildRankingInsights(items),
  }), { status: 200 }));
});
afterEach(() => { cleanup(); useI18n.setState({ lang: "ko" }); document.documentElement.lang = ""; });

describe("영어 랭킹의 접힌 내용", () => {
  it("신호·산식·출처와 '왜 이 순위?'를 모두 펼쳐도 한글이 남지 않는다", async () => {
    render(<MemoryRouter><RankingBoard /></MemoryRouter>);
    fireEvent.click((await screen.findAllByTestId("rank-row-why-btn"))[0]!);
    const support = screen.getByTestId("ranking-supporting-details");
    support.setAttribute("open", "");
    expect(copyOf(support)).toContain("titles rescored on request");
    expect(copyOf(support)).toContain("Naver Webtoon");
    expect(copyOf(support)).not.toMatch(HANGUL);

    const why = screen.getByTestId("rank-row-score-breakdown");
    expect(why.textContent).toContain(SYNOPSIS);
    for (const axis of RANK_AXES) {
      fireEvent.click(screen.getByTestId(`score-breakdown-axis-${axis.key}`));
      expect(screen.getByTestId("score-breakdown-panel").getAttribute("data-axis")).toBe(axis.key);
      expect(copyOf(why)).not.toMatch(HANGUL);
    }
    for (const [index] of RANK_AXES.entries()) {
      fireEvent.click(support.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")[index]!);
      expect(copyOf(support)).not.toMatch(HANGUL);
    }
  });

  it("거르기의 기간과 조건 이름표에 한글이 남지 않는다", async () => {
    render(<MemoryRouter><RankingBoard /></MemoryRouter>);
    await screen.findAllByTestId("rank-row-why-btn");
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    const panel = screen.getByRole("region", { name: "Additional ranking filters and display" });
    expect(screen.getByRole("combobox", { name: "Ranking period" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Romance fantasy" })).toBeTruthy();
    expect(copyOf(panel)).not.toMatch(HANGUL);
  });

  it("거르기의 모든 칸에 한글이 없고, 누르면 원래 값이 나간다", () => {
    const onChange = vi.fn();
    const { container } = render(<TitleFilterPanel value={EMPTY_TITLE_FILTERS} onChange={onChange} savedCount={2} remember={false} onToggleRemember={vi.fn()} />);
    expect(copyOf(container)).not.toMatch(HANGUL);
    fireEvent.click(screen.getByRole("button", { name: "Martial arts" }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ genres: ["무협"] }));
    fireEvent.click(screen.getByRole("button", { name: "KakaoPage" }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ platforms: ["kakao-page"] }));
  });

  it("줄의 형식·상태·지표·플랫폼·장르 이름에 한글이 남지 않는다", () => {
    for (const { key } of RANK_AXES) {
      const { container, unmount } = render(<MemoryRouter>{items.map((ranked) => <RankRow key={ranked.rank} ranked={ranked} axis={key} metric={metricFor(key)} />)}</MemoryRouter>);
      const copy = copyOf(container);
      for (const name of ["Webtoon", "Ongoing", "Completed", "Naver Webtoon"]) expect(copy).toContain(name);
      expect(copy.replaceAll("테스트", "")).not.toMatch(HANGUL);
      unmount();
    }
  });

  it("같은 기준은 분해와 산정 방식에서도 같은 이름이다", () => {
    const method = render(<RankingMethod />);
    for (const { key } of RANK_AXES) expect(within(method.container).getByText(RANK_AXIS_EN[key].label)).toBeTruthy();
    method.unmount();
    render(<MemoryRouter><ScoreBreakdown title={items[0]!.title} axis="favorites" allowAxisSwitch compact /></MemoryRouter>);
    for (const { key } of RANK_AXES) expect(screen.getByTestId(`score-breakdown-axis-${key}`).textContent).toContain(RANK_AXIS_EN[key].label);
  });

  it("좁은 분해 칸은 이름을 쪼개지 않고 값을 다음 줄 오른쪽으로 내린다", () => {
    const { container } = render(<MemoryRouter><ScoreBreakdown title={items[0]!.title} compact /></MemoryRouter>);
    const rows = [...container.querySelectorAll("dl > div")];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.classList.contains("flex-wrap")).toBe(true);
      expect(row.querySelector("dd")?.classList.contains("ml-auto")).toBe(true);
    }
  });

  it("산정 방식의 산식도 영어다", () => {
    const { container } = render(<RankingMethod />);
    expect(container.textContent).not.toMatch(HANGUL);
  });

  it("모르는 서버 문장과 장르는 받은 그대로 보여 준다", () => {
    const reliability = { ...buildRankingReliability({ items }), basis: ["처음 보는 근거"] };
    render(<SignalWorkbench meta={{ reliability } as never} insights={{ ...buildRankingInsights(items), topGenres: [{ name: "기타", count: 1, share: 9 }] }} />);
    expect(screen.getByText("처음 보는 근거")).toBeTruthy();
    expect(screen.getByText("기타 9%")).toBeTruthy();
    expect(rankingSignalEn("1개 후보를 요청 시점에 재계산")).toBe("1 title rescored on request");
  });

  it("신뢰도 세 단계의 이름을 모두 옮긴다", () => {
    for (const label of ["신뢰 높음", "주의해서 해석", "폴백 중심"]) expect(rankingSignalEn(label)).not.toMatch(HANGUL);
  });
});

describe("점수 항목의 두 언어", () => {
  const statuses = [items[0]!.title, items[1]!.title, ranked(3, { status: "hiatus" }).title, ranked(4, { updateDays: [], availability: [] }).title];

  it("모든 기준과 연재 상태에서 영어 항목에 한글이 없고 숫자는 한국어와 같다", () => {
    const digits = (text: string) => text.match(/[\d.]+/gu) ?? [];
    for (const { key } of RANK_AXES) for (const title of statuses) {
      const ko = explainScore(title, key);
      const en = explainScore(title, key, "en");
      expect(JSON.stringify(en)).not.toMatch(HANGUL);
      expect(en.map((factor) => digits(factor.value))).toEqual(ko.map((factor) => digits(factor.value)));
    }
  });

  it("플랫폼 정보가 없으면 개수를 적지 않는다", () => {
    const platformOf = (count: number, lang: "ko" | "en") => {
      const title = ranked(5, { availability: PLATFORM_LIST.slice(0, count).map((platform) => ({ platformId: platform.id, pricing: "free", url: "" })) }).title;
      return explainScore(title, "popular", lang)[4]?.value;
    };
    expect([platformOf(0, "ko"), platformOf(0, "en")]).toEqual(["플랫폼 정보 없음 ×1.00", "No platform listed ×1.00"]);
    expect([platformOf(1, "ko"), platformOf(1, "en")]).toEqual(["1개 플랫폼 ×1.00", "1 platform ×1.00"]);
    expect(platformOf(2, "ko")).toMatch(/^2개 플랫폼 ×/u);
  });

  it("한국어 값은 그대로다", () => {
    expect(explainScore(items[0]!.title, "popular").map((factor) => factor.label))
      .toEqual(["플랫폼 내 인기 백분위", "플랫폼 도달 가중", "데이터 신뢰", "연재 신선도", "멀티플랫폼 유통", "베이즈 평점"]);
    expect(explainScore(items[0]!.title, "popular")[3]?.value).toMatch(/^연재중\(요일 확인\) ×/u);
  });
});
