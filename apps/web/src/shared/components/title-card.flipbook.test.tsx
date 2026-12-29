// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TitleCard } from "@/shared/components/title-card";
import type { Title } from "@/shared/lib/types";

const motionState = vi.hoisted(() => ({ reduced: false }));

vi.mock("@/shared/navigation/router-link", () => ({
  default: ({ href, children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { children?: ReactNode }) => (
    <a {...props} href={href} onClick={(event) => event.preventDefault()}>
      {children}
    </a>
  ),
}));
vi.mock("@/shared/fx", () => ({ playSfx: vi.fn(), triggerParticleBurst: vi.fn() }));
vi.mock("@/shared/components/spatial-campus/CampusObjectSource", () => ({ CampusObjectSource: () => null }));
vi.mock("@/shared/components/title-poster", () => ({ TitlePoster: () => <div data-testid="base-poster" /> }));
vi.mock("@/shared/components/bookmark-button", () => ({ BookmarkButton: () => <button type="button">북마크</button> }));
vi.mock("@/shared/components/availability", () => ({ AvailabilityDots: () => null, PlatformTags: () => null }));
vi.mock("@/shared/components/ui/stars", () => ({ RatingInline: () => null }));
vi.mock("@/shared/components/ui/chip", () => ({ GenreChip: () => null }));
vi.mock("@/shared/components/ui/spectrum-bar", () => ({ GenreSpectrum: () => null }));
vi.mock("@/shared/lib/store", () => ({ useIsBookmarked: () => false }));
// 포커스 시 TitleCard가 예측 프리페치 모듈을 동적 import로 불러오는데,
// 테스트 환경이 먼저 해제되면 Vitest EnvironmentTeardownError(compute-pressure)로
// 스위트가 깨지는 경합이 있어 플립북 검증에 불필요한 프리페치만 차단한다.
vi.mock("@/shared/navigation/predictive-prefetch", () => ({
  prefetchCatalogTitleIntent: vi.fn(() => false),
}));

const baseTitle: Title = {
  id: "flip-test-1",
  slug: "flip-test-1",
  title: "플립북 검증 작품",
  type: "webtoon",
  author: "검증 작가",
  genres: ["판타지"],
  tags: [],
  synopsis: "카드 호버 3컷 플립북 테스트 전용 데이터",
  cover: ["#222222", "#999999"],
  coverImage: "https://example.com/cover.webp",
  status: "ongoing",
  ageRating: "all",
  releaseYear: 2026,
  availability: [{ platformId: "naver-webtoon", pricing: "free" }],
  stats: {
    views: 10,
    likes: 1,
    bookmarks: 1,
    ratingAvg: 4.5,
    ratingCount: 2,
    ratingDist: [0, 0, 0, 1, 1],
    rankDelta: 0,
    trendingScore: 1,
    completionRate: 50,
    bingeIndex: 50,
  },
};

function stubMatchMedia() {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: query.includes("prefers-reduced-motion: reduce") ? motionState.reduced : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
      onchange: null,
    }),
  });
}

describe("TitleCard 3컷 플립북 미리보기", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    motionState.reduced = false;
    stubMatchMedia();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("기본 화면에서는 줄거리를 감추고 키보드 초점과 포인터가 닿으면 보여 준다", () => {
    const card = render(<TitleCard title={baseTitle} />);
    const overlay = card.getByText(baseTitle.synopsis).parentElement;
    for (const utility of ["invisible", "group-hover:visible", "group-focus-within:visible", "motion-reduce:transition-none"]) {
      expect(overlay?.classList.contains(utility)).toBe(true);
    }
  });

  it("단일 표지 카드나 중복 URL만 주어지면 플립북 점과 추가 이미지를 렌더하지 않는다", () => {
    const view = render(<TitleCard title={baseTitle} />);
    expect(view.container.querySelector("[data-flipbook-dots]")).toBeNull();
    expect(view.container.querySelector("[data-flipbook-frame]")).toBeNull();

    view.rerender(<TitleCard title={baseTitle} previewImages={[baseTitle.coverImage!]} />);
    expect(view.container.querySelector("[data-flipbook-dots]")).toBeNull();
    expect(view.container.querySelector("[data-flipbook-frame]")).toBeNull();
  });

  it("복수 썸네일 카드에서 호버 시 3컷 인디케이터 점과 함께 컷이 순환하고 떠나면 0으로 돌아간다", () => {
    const view = render(
      <TitleCard
        title={baseTitle}
        previewImages={[
          "https://example.com/cut-2.webp",
          "https://example.com/cut-3.webp",
          "https://example.com/cut-4.webp",
        ]}
      />,
    );

    const card = view.container.firstElementChild as HTMLElement;
    const dots = view.container.querySelector("[data-flipbook-dots]") as HTMLElement;
    expect(dots).not.toBeNull();
    expect(dots.dataset.flipbookCount).toBe("3");
    expect(dots.dataset.flipbookIndex).toBe("0");

    fireEvent.pointerEnter(card, { pointerType: "mouse" });
    expect(dots.dataset.flipbookActive).toBe("true");
    expect(view.container.querySelectorAll("[data-flipbook-frame]")).toHaveLength(2);

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(dots.dataset.flipbookIndex).toBe("1");

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(dots.dataset.flipbookIndex).toBe("2");

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(dots.dataset.flipbookIndex).toBe("0");

    fireEvent.pointerLeave(card);
    expect(dots.dataset.flipbookActive).toBe("false");
    expect(dots.dataset.flipbookIndex).toBe("0");
  });

  it("키보드 포커스에도 컷이 전환되고 포커스가 나가면 정지한다", () => {
    const view = render(
      <TitleCard
        title={baseTitle}
        previewImages={["https://example.com/cut-2.webp", "https://example.com/cut-3.webp"]}
      />,
    );
    const link = view.container.querySelector("a") as HTMLAnchorElement;
    const dots = view.container.querySelector("[data-flipbook-dots]") as HTMLElement;

    fireEvent.focus(link);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(dots.dataset.flipbookIndex).toBe("1");

    fireEvent.blur(link, { relatedTarget: null });
    expect(dots.dataset.flipbookIndex).toBe("0");
    expect(dots.dataset.flipbookActive).toBe("false");
  });

  it("prefers-reduced-motion 환경에서는 호버해도 컷이 자동 전환되지 않는다", () => {
    motionState.reduced = true;
    const view = render(
      <TitleCard
        title={baseTitle}
        previewImages={["https://example.com/cut-2.webp", "https://example.com/cut-3.webp"]}
      />,
    );
    const card = view.container.firstElementChild as HTMLElement;
    const dots = view.container.querySelector("[data-flipbook-dots]") as HTMLElement;

    fireEvent.pointerEnter(card, { pointerType: "mouse" });
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(dots.dataset.flipbookIndex).toBe("0");
  });

  it("미리보기 이미지가 깨지면 목록에서 제외하고 2장 미만이면 단일 표지로 폴백한다", () => {
    const view = render(
      <TitleCard title={baseTitle} previewImages={["https://example.com/broken.webp"]} />,
    );
    const card = view.container.firstElementChild as HTMLElement;
    fireEvent.pointerEnter(card, { pointerType: "mouse" });

    const brokenImg = view.container.querySelector("[data-flipbook-frame='1']") as HTMLImageElement;
    expect(brokenImg).not.toBeNull();
    fireEvent.error(brokenImg);

    expect(view.container.querySelector("[data-flipbook-dots]")).toBeNull();
    expect(view.container.querySelector("[data-flipbook-frame]")).toBeNull();
  });

  it("성인 등급(19) 작품은 추가 미리보기 이미지가 있어도 플립북을 켜지 않는다", () => {
    const view = render(
      <TitleCard
        title={{ ...baseTitle, ageRating: "19" }}
        previewImages={["https://example.com/cut-2.webp", "https://example.com/cut-3.webp"]}
      />,
    );
    expect(view.container.querySelector("[data-flipbook-dots]")).toBeNull();
  });
});
