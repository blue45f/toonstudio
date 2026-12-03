// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TitleDetailPage } from "./TitleDetailPage";
import { resetTitleTrustSealEndpointGuard } from "./use-title-trust-seal";

import { useI18n } from "@/shared/lib/i18n-core";
import { buildReaderTrustSeal } from "@/shared/lib/reader-trust-seal";

const resource = vi.hoisted(() => ({
  loading: false,
  error: null as string | null,
  notFound: false,
  data: null as Record<string, unknown> | null,
}));
vi.mock("@/platform/use-api-resource", () => ({
  useApiResource: () => ({ ...resource, reload: vi.fn() }),
}));
vi.mock("@/platform/environment/use-app-config", () => ({ useAppConfig: () => ({ showSynopsis: true }) }));
vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(), useJsonLd: vi.fn(), useMetaDescription: vi.fn(),
  useMetaRobots: vi.fn(), usePageSocialMeta: vi.fn(),
}));

const initialLanguage = useI18n.getState().lang;
const originalFetch = globalThis.fetch;

/** 완독 리뷰가 많고 오리지널 연재인 작품. 예전에는 이것만으로 인증 등급을 매겼다. */
function detailFor(slug: string) {
  const title = {
    id: `t-${slug}`,
    slug,
    type: "webtoon",
    title: "안개 속의 신호",
    author: "테스트 작가",
    genres: ["판타지"],
    tags: ["회귀", "성장"],
    synopsis: "인증 등급 근거를 확인하는 작품",
    cover: ["oklch(0.45 0.14 260)", "oklch(0.28 0.1 240)"],
    status: "ongoing",
    ageRating: "all",
    releaseYear: 2026,
    updateDays: ["월"],
    availability: [{ platformId: "naver-webtoon", pricing: "free", url: "https://comic.naver.com/", isOriginal: true }],
    stats: {
      views: 12000, likes: 850, bookmarks: 430, ratingAvg: 4.8, ratingCount: 120,
      ratingDist: [2, 3, 5, 20, 90], rankDelta: 1, trendingScore: 88, completionRate: 76, bingeIndex: 82,
    },
  };
  const reviews = [1, 2, 3, 4, 5].map((index) => ({
    id: `r-${index}`,
    titleId: title.id,
    author: `독자${index}`,
    avatar: "#888888",
    rating: 5,
    text: "끝까지 재미있게 읽었어요.",
    tags: [],
    spoiler: false,
    likes: 3,
    createdAt: `2026-11-0${index}T00:00:00.000Z`,
    progress: "완독",
  }));
  return {
    title, original: title, reviews, similar: [], byAuthor: [], adaptations: [], hasFamily: false,
    reviewAvg: 5, reviewCount: reviews.length, generatedAt: "2026-11-08T00:00:00.000Z", source: "test",
  };
}

const issuedSeal = buildReaderTrustSeal({
  seriesTitle: "안개 속의 신호",
  verifiedStagesCount: 10,
  totalStagesCount: 10,
  commercialAssetsCleared: true,
  aiTrainingOptOut: true,
  voiceConsentVerified: true,
  globalLocalesCount: 2,
  masterAuditHash: "detail-audit-hash-01",
  issuedAtIso: "2026-12-01T00:00:00.000Z",
});

const ACTIVE_BODY = {
  seal: issuedSeal,
  effectiveStatus: "active",
  effectiveLevel: issuedSeal.level,
  matchedRevocation: null,
  tdmReservation: 1,
  summary: "클린 IP 10단계 실시간 유효",
  supersededSealDigestHash: null,
};

const NOT_ISSUED_BODY = {
  seal: null,
  effectiveStatus: "not-issued",
  effectiveLevel: "unverified",
  matchedRevocation: null,
  tdmReservation: null,
  summary: "발급된 인증이 없어요",
  supersededSealDigestHash: null,
};

/** 트러스트 배지 조회만 응답하고, 그 밖의 조회는 jsdom 기본처럼 실패시킨다. */
function stubTrustSealFetch(body: unknown) {
  const mockFetch = vi.fn<typeof fetch>(async (input) => {
    if (!String(input).includes("/trust-seal")) throw new TypeError("Failed to fetch");
    return { ok: true, status: 200, json: async () => body } as unknown as Response;
  });
  globalThis.fetch = mockFetch as unknown as typeof fetch;
  return () => mockFetch.mock.calls.filter(([input]) => String(input).includes("/trust-seal"));
}

async function settleFetches() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function renderDetail(slug: string) {
  resource.data = detailFor(slug);
  return render(
    <MemoryRouter initialEntries={[`/title/${slug}`]}>
      <Routes>
        <Route path="/title/:slug" element={<TitleDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  resetTitleTrustSealEndpointGuard();
});

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  resource.data = null;
  useI18n.setState({ lang: initialLanguage });
});

describe("작품 상세의 인증 등급은 운영자가 발급한 인증에서만 나온다", () => {
  it("발급된 인증이 없으면 완독 리뷰가 많고 오리지널이어도 등급·배지를 그리지 않고 리뷰 신호만 보여 준다", async () => {
    const trustSealCalls = stubTrustSealFetch(NOT_ISSUED_BODY);
    renderDetail("fog-signal");
    await waitFor(() => expect(trustSealCalls()).toHaveLength(1));
    await settleFetches();

    const card = screen.getByTestId("review-trust-card");
    expect(card.textContent).toContain("리뷰 신뢰 보정 평점");
    expect(screen.queryByTestId("review-trust-ecosystem-strip")).toBeNull();
    expect(screen.queryByTestId("reader-trust-seal-pill")).toBeNull();
    for (const claim of ["플래티넘 클린 IP", "골드 검증", "기본 검증", "불법유출 감시 정상", "무단 수집 차단 정책 적용"]) {
      expect(document.body.textContent).not.toContain(claim);
    }
  });

  it("유효한 인증이 있으면 그 인증으로 등급을 매기고, 근거 없는 단속·감시 주장은 하지 않는다", async () => {
    const trustSealCalls = stubTrustSealFetch(ACTIVE_BODY);
    renderDetail("fog-signal");

    expect((await screen.findByTestId("reader-trust-seal-pill")).textContent).toContain("클린 IP 10단계 완전 인증작");
    expect(trustSealCalls()).toHaveLength(1);
    const strip = screen.getByTestId("review-trust-ecosystem-strip");
    expect(strip.textContent).toContain("발급된 인증 기준 신뢰 등급");
    expect(screen.getByTestId("review-trust-ecosystem-tier").textContent).toBe("플래티넘 클린 IP");
    expect(strip.textContent).toContain("AI 학습 거부(TDMRep) 표시");
    for (const claim of ["불법유출 감시 정상", "유출 의심 컷 감지됨", "무단 수집 차단 정책 적용"]) {
      expect(strip.textContent).not.toContain(claim);
    }
  });

  it("철회된 인증은 배지에 철회를 알리고 등급을 매기지 않는다", async () => {
    stubTrustSealFetch({
      ...ACTIVE_BODY,
      effectiveStatus: "revoked",
      effectiveLevel: "unverified",
      matchedRevocation: {
        revocationId: "REV-DETAIL",
        sealDigestHash: issuedSeal.sealDigestHash,
        reasonCode: "asset-takedown",
        reasonDetail: "외부 소재 신고",
        revokedAtIso: "2026-12-02T00:00:00.000Z",
      },
    });
    renderDetail("fog-signal");

    expect((await screen.findByTestId("reader-trust-seal-pill")).textContent).toBe("인증 철회됨");
    expect(screen.queryByTestId("review-trust-ecosystem-strip")).toBeNull();
  });

  it("외부 플랫폼 작품은 서버가 유효한 인증을 돌려줘도 조회하지 않고 배지·등급을 그리지 않는다", async () => {
    const trustSealCalls = stubTrustSealFetch(ACTIVE_BODY);
    renderDetail("nw-769209");
    await settleFetches();

    expect(trustSealCalls()).toHaveLength(0);
    expect(screen.queryByTestId("reader-trust-seal-pill")).toBeNull();
    expect(screen.queryByTestId("review-trust-ecosystem-strip")).toBeNull();
  });

  it("영어로 바꾸면 리뷰 신호·등급 띠의 문구를 영어로 보여 준다", async () => {
    useI18n.setState({ lang: "en" });
    stubTrustSealFetch(ACTIVE_BODY);
    renderDetail("fog-signal");

    await screen.findByTestId("reader-trust-seal-pill");
    expect(screen.getByTestId("review-trust-card").textContent).toContain("Review trust-adjusted rating");
    const strip = screen.getByTestId("review-trust-ecosystem-strip");
    expect(strip.textContent).toContain("Trust tier from the issued certification");
    expect(screen.getByTestId("review-trust-ecosystem-tier").textContent).toBe("Platinum clean IP");
    expect(strip.textContent).toContain("AI training opt-out declared (TDMRep)");
    expect(strip.textContent).not.toMatch(/[가-힣]/u);
  });
});
