// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createCreatorMarketplacePortableDelivery } from "@/platform/creator-marketplace-client";
import type {
  CreatorMarketplaceResourceKind,
  CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";

import { useMarketResources, type MarketResourcesPage } from "../hooks/use-market-resources";
import { MARKET_KINDS, marketKindMeta } from "../models/market-kind";
import {
  DEFAULT_MARKET_PRODUCTION_PROFILE,
  MARKET_PRODUCTION_PROFILE_STORAGE_KEY,
} from "../models/market-production-fit";
import { MarketBrowsePage } from "../pages/MarketBrowsePage";
import { MarketHomePage } from "../pages/MarketHomePage";

import { MarketBeginnerStarterBar } from "./MarketBeginnerStarterBar";
import { MarketHomeSearch } from "./MarketHomeSearch";
import { MarketProductionFitBadge } from "./MarketProductionFitBadge";
import { MarketResourceCard } from "./MarketResourceCard";
import { MarketResourceCover } from "./MarketResourceCover";

vi.mock("../hooks/use-market-resources", () => ({
  useMarketResources: vi.fn(),
}));
vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useJsonLd: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));
vi.mock("@/shared/hooks/use-media-query", () => ({ useMediaQuery: () => false }));

const useResources = vi.mocked(useMarketResources);

function emptyPage(items: CreatorMarketplaceResourceRecord[] = []): MarketResourcesPage {
  return {
    items,
    loading: false,
    loadingMore: false,
    error: null,
    loadMoreError: null,
    hasMore: false,
    stale: false,
    staleSavedAt: null,
    loadMore: vi.fn(),
    reload: vi.fn(),
  };
}

async function makeRecord(
  kind: CreatorMarketplaceResourceKind,
  id = `rec-${kind}`,
): Promise<CreatorMarketplaceResourceRecord> {
  const delivery =
    kind === "template"
      ? await createCreatorMarketplacePortableDelivery("template", {
          templateId: "webtoon-scroll-default",
        })
      : kind === "brush"
        ? await createCreatorMarketplacePortableDelivery("brush", {
            snapshot: { name: "G-Pen", size: 8, opacity: 0.9 },
          })
        : {
            mode: "procedural-recipe" as const,
            mediaType: `application/vnd.toonstudio.${kind}+json` as const,
            payload: {
              schemaVersion: 1 as const,
              resourceKind: kind,
              runtime: (kind === "3d-asset"
                ? "studio-3d-asset-v1"
                : "studio-procedural-asset-v1") as "studio-3d-asset-v1" | "studio-procedural-asset-v1",
              definition: {
                recipeId: kind === "3d-asset" ? "tea-table-stage" : "speech-balloon-pack",
              },
            },
            sha256: "c".repeat(64),
            byteSize: 128,
          };

  return {
    schemaVersion: 1,
    packageId: `original/${kind}/vivid-sample`,
    name: `샘플 ${kind} 소재`,
    description: "테스트용 마켓 리소스",
    kind,
    resourceVersion: "1.0.0",
    minimumStudioVersion: "0.1.0",
    tags: ["학교", "선화"],
    license: "cc0-1.0",
    attributionText: "",
    containsAi: false,
    provenance: { origin: "original", authoredByPublisher: true },
    compatibility: { engines: ["canvas2d", "webgl2"] },
    entries: [
      {
        id: `${kind}/main`,
        kind,
        name: `엔트리 ${kind}`,
        delivery,
      },
    ],
    id,
    manifestHash: "b".repeat(64),
    manifestByteSize: 512,
    publisher: { id: "pub-1", name: "아틀리에 공방", avatar: null },
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-05T00:00:00.000Z",
    isOwner: false,
    access: "free",
  };
}

beforeEach(() => {
  window.localStorage.clear();
  useResources.mockReturnValue(emptyPage());
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe("소재 마켓 Zero-Violet · 절차적 커버 · 직관적 필터 · 슬림 카드 계약", () => {
  it("market-kind.ts는 Zero-Violet(270~320° 0건)을 준수하며 filter hue가 청록(215)으로 교정된다", () => {
    expect(marketKindMeta("filter").hue).toBe(215);
    for (const entry of MARKET_KINDS) {
      expect(entry.hue >= 270 && entry.hue <= 320, `${entry.kind}: hue=${entry.hue}`).toBe(false);
    }
  });

  it("template · asset · 3d-asset 절차적 커버는 kind.hue OKLCH 그라디언트와 상단 2px 종류 띠를 렌더링한다", async () => {
    for (const kind of ["template", "asset", "3d-asset"] as const) {
      const record = await makeRecord(kind);
      const expectedHue = String(marketKindMeta(kind).hue);
      const { container, unmount } = render(
        <div className="relative h-40 w-64">
          <MarketResourceCover record={record} />
        </div>,
      );

      const band = container.querySelector<HTMLElement>(`[data-market-kind-band="${kind}"]`);
      const cover = container.querySelector<HTMLElement>(`[data-market-procedural-cover="${kind}"]`);
      expect(band, `${kind} top band`).not.toBeNull();
      expect(band?.style.background).toContain(expectedHue);
      expect(cover, `${kind} procedural cover`).not.toBeNull();
      expect(cover?.style.background).toContain("oklch(");
      expect(cover?.style.background).toContain(expectedHue);
      unmount();
    }
  });

  it("MarketHomeSearch와 MarketBrowsePage는 개발자 문법 대신 자연어 예시 placeholder를 표시한다", () => {
    render(
      <MemoryRouter initialEntries={["/market"]}>
        <MarketHomeSearch />
      </MemoryRouter>,
    );
    const homeInput = screen.getByRole<HTMLInputElement>("searchbox", { name: "찾고 싶은 소재" });
    expect(homeInput.placeholder).toContain("학교 배경");
    expect(homeInput.placeholder).not.toMatch(/kind:|tag:|-호러/u);

    cleanup();
    render(
      <MemoryRouter initialEntries={["/market/browse"]}>
        <MarketBrowsePage />
      </MemoryRouter>,
    );
    const browseInput = screen.getByRole<HTMLInputElement>("searchbox", { name: "어떤 소재가 필요한가요?" });
    expect(browseInput.placeholder).toContain("학교 배경");
    expect(browseInput.placeholder).not.toMatch(/kind:|tag:|-호러/u);
    expect(screen.queryByRole("combobox", { name: "소재 종류 필터" })).toBeNull();
  });

  it("MarketHomePage는 거르기 단추 하나 안에 전체·네 이용 조건·목표별 추천 4종을 담고, 기본은 접혀 있다", async () => {
    const brushRec = await makeRecord("brush", "r-brush");
    const bg3dRec = await makeRecord("3d-asset", "r-3d");
    useResources.mockReturnValue(emptyPage([brushRec, bg3dRec]));
    // 이 파일은 넓은 화면(useMediaQuery=false)으로 고정돼 있어 거르기가 단추 곁 목록으로 열린다.
    render(
      <MemoryRouter initialEntries={["/market"]}>
        <MarketHomePage />
      </MemoryRouter>,
    );

    // 접힌 상태: 첫 화면에는 선택 상자·칩 줄·스타터 바가 없다.
    expect(screen.queryByRole("combobox", { name: "이용 조건" })).toBeNull();
    expect(screen.queryByTestId("market-beginner-starter-bar")).toBeNull();
    expect(screen.queryByTestId("market-active-marks")).toBeNull();

    fireEvent.keyDown(screen.getByRole("button", { name: "거르기" }), { key: "Enter" });
    // 켜짐 상태가 있는 고르기 항목이라 모두 menuitemcheckbox다.
    const choices = screen.getAllByRole("menuitemcheckbox");
    const items = choices.map((item) => item.textContent);
    expect(items.slice(0, 5)).toEqual(["전체", "무료·CC0", "상업 허용", "No-AI", "팀 공유"]);
    expect(items.slice(-4)).toEqual(["배경 3D 빨리 채우기", "선화·채색 브러시 찾기", "무료·상업용 안심 소재", "원고 위에서 먼저 시험"]);
    expect(choices.filter((item) => item.getAttribute("aria-checked") === "true").map((item) => item.textContent)).toEqual(["전체"]);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "No-AI" }));
    expect(within(screen.getByTestId("market-active-marks")).getByRole("button", { name: "No-AI 해제" })).toBeTruthy();

    const starterSource = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/market/components/MarketBeginnerStarterBar.tsx"),
      "utf8",
    );
    expect(starterSource).not.toContain("Sparkles");
    expect(MarketBeginnerStarterBar).toBeTypeOf("function");
  });

  it("MarketProductionFitBadge와 MarketResourceCard는 영문 manifest 노출 0건·내부 중복 점 제거·최대 2배지를 보장한다", async () => {
    window.localStorage.setItem(
      MARKET_PRODUCTION_PROFILE_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_MARKET_PRODUCTION_PROFILE, studioVersion: "1.0.0" }),
    );
    const record = await makeRecord("3d-asset", "r-fit");
    const { container } = render(
      <MemoryRouter>
        <MarketProductionFitBadge record={record} />
      </MemoryRouter>,
    );

    const badge = container.firstElementChild as HTMLElement;
    expect(badge.getAttribute("title")).toContain("출고 기준");
    expect(badge.getAttribute("title")).not.toMatch(/manifest/iu);
    expect(badge.querySelector(".rounded-full")).toBeNull();

    cleanup();
    const previewFn = vi.fn();
    const cardView = render(
      <MemoryRouter>
        <MarketResourceCard record={record} onQuickPreview={previewFn} />
      </MemoryRouter>,
    );
    // 카드 위 표식은 사용권과 No-AI 둘뿐이다. 제작 적합도는 미리보기(한 번)에서 읽는다.
    expect(cardView.container.querySelector("[data-market-card-badges]")).toBeNull();
    expect(cardView.container.querySelector(".market-card__marks")?.querySelectorAll(".market-card__mark").length).toBeLessThanOrEqual(2);
    expect(cardView.container.textContent).not.toMatch(/manifest/iu);
    expect(cardView.queryByRole("link", { name: /자세히/u })).toBeNull();
    fireEvent.click(cardView.getByRole("button", { name: `${record.name} 미리보기` }));
    expect(previewFn).toHaveBeenCalledWith(record);
  });
});
