// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useMarketProductionProfile } from "../hooks/use-market-production-profile";
import { useMarketResourceDetail } from "../hooks/use-market-resource-detail";
import { useMarketResources } from "../hooks/use-market-resources";
import {
  DEFAULT_MARKET_PRODUCTION_PROFILE,
  mergeMarketProductionProfile,
} from "../models/market-production-fit";

import { MarketFitLabPage } from "./MarketFitLabPage";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

vi.mock("../hooks/use-commerce-config", () => ({
  useCommerceConfig: () => ({ config: null, isPaidMode: false, loading: false, failed: false }),
}));
vi.mock("../hooks/use-market-production-profile", () => ({
  useMarketProductionProfile: vi.fn(),
}));
vi.mock("../hooks/use-market-resource-detail", () => ({
  useMarketResourceDetail: vi.fn(() => ({
    record: null,
    loading: false,
    error: null,
    stale: false,
    staleSavedAt: null,
    reload: vi.fn(),
  })),
}));
vi.mock("../hooks/use-market-resources", () => ({
  useMarketResources: vi.fn(),
}));
vi.mock("../components/MarketNavHeader", () => ({
  MarketNavHeader: () => <nav>마켓 내비게이션</nav>,
}));
vi.mock("../components/MarketProductionProfileEditor", () => ({
  MarketProductionProfileEditor: ({
    profile,
    onChange,
  }: {
    profile: { engine: string };
    onChange: (patch: Record<string, unknown>) => void;
  }) => (
    <section data-testid="profile-editor-mock" data-engine={profile.engine}>
      제작 조건 편집기
      <button type="button" onClick={() => onChange({ engine: "webgl2" })}>
        엔진 수동 변경
      </button>
    </section>
  ),
}));
vi.mock("../components/MarketResourceCard", () => ({
  MarketResourceCard: ({
    record,
    onQuickPreview,
  }: {
    record: CreatorMarketplaceResourceRecord;
    onQuickPreview?: (record: CreatorMarketplaceResourceRecord) => void;
  }) => (
    <>
      <article data-testid="fit-card">{record.name}</article>
      {onQuickPreview ? (
        <button type="button" onClick={() => onQuickPreview(record)}>
          {record.name} 미리보기
        </button>
      ) : null}
    </>
  ),
}));
vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

const useProfile = vi.mocked(useMarketProductionProfile);
const useDetail = vi.mocked(useMarketResourceDetail);
const useResources = vi.mocked(useMarketResources);

function record(
  name: string,
  id: string,
  minimumStudioVersion: string,
  updatedAt: string,
): CreatorMarketplaceResourceRecord {
  return {
    schemaVersion: 1,
    packageId: `original/palette/${name.toLowerCase()}`,
    name,
    description: `${name} 설명`,
    kind: "palette",
    resourceVersion: "1.1.0",
    minimumStudioVersion,
    tags: [name.toLowerCase()],
    license: "cc0-1.0",
    attributionText: "",
    containsAi: false,
    provenance: { origin: "original", authoredByPublisher: true },
    compatibility: { engines: ["canvas2d"] },
    entries: [{
      id: `palette/${name.toLowerCase()}`,
      kind: "palette",
      name,
      delivery: {
        mode: "builtin-ref",
        runtimeRef: `studio-palette:${name.toLowerCase()}`,
        byteSize: 0,
        sha256: "a".repeat(64),
      },
    }],
    id,
    manifestHash: "b".repeat(64),
    manifestByteSize: 256,
    publisher: { id: "author-1", name: "테스트 작가", avatar: null },
    createdAt: updatedAt,
    updatedAt,
    isOwner: false,
    access: "free",
  } as CreatorMarketplaceResourceRecord;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("MarketFitLabPage", () => {
  it("ranks the loaded server page by fit and supports transparent local filtering", () => {
    const ready = record(
      "Ready",
      "123e4567-e89b-42d3-a456-426614174001",
      "1.0.0",
      "2026-08-01T01:00:00.000Z",
    );
    const blocked = record(
      "Blocked",
      "123e4567-e89b-42d3-a456-426614174002",
      "9.0.0",
      "2026-09-01T01:00:00.000Z",
    );
    useProfile.mockReturnValue({
      profile: mergeMarketProductionProfile(DEFAULT_MARKET_PRODUCTION_PROFILE, {
        studioVersion: "1.4.0",
      }),
      hydrated: true,
      persistenceAvailable: true,
      updateProfile: vi.fn(),
      replaceProfile: vi.fn(),
      resetProfile: vi.fn(),
    });
    useResources.mockReturnValue({
      items: [blocked, ready],
      loading: false,
      loadingMore: false,
      error: null,
      loadMoreError: null,
      hasMore: false,
      stale: false,
      staleSavedAt: null,
      loadMore: vi.fn(),
      reload: vi.fn(),
    });

    render(<MemoryRouter><MarketFitLabPage /></MemoryRouter>);

    expect(screen.getByRole("heading", { name: "소재 맞춤" })).toBeTruthy();
    expect(screen.getByTestId("market-fit-lab-guide")).toBeTruthy();
    expect(screen.getByTestId("market-fit-rea-benchmark-bar")).toBeTruthy();
    expect(screen.getAllByTestId("fit-card").map((element) => element.textContent))
      .toEqual(["Ready", "Blocked"]);
    // 프리셋 활성화 시 실제 적합성 판정이 다시 계산되어야 한다 (canvas2d 전용 Ready가 Three.js 기준으로 차단됨).
    fireEvent.click(screen.getByTestId("market-fit-rea-preset-vrm-humanoid-rig"));
    expect(screen.getByTestId("market-fit-rea-benchmark-status").textContent).toContain("VRM 1.0 · Three.js");
    expect(screen.getAllByText(/Three\.js 호환 선언이 없어요/).length).toBeGreaterThan(0);
    // 다시 누르면 기본 내 조건으로 돌아간다.
    fireEvent.click(screen.getByTestId("market-fit-rea-preset-vrm-humanoid-rig"));
    expect(screen.getAllByTestId("fit-card").map((element) => element.textContent))
      .toEqual(["Ready", "Blocked"]);
    fireEvent.keyDown(screen.getByRole("button", { name: /전체 2/ }), { key: "Enter" });
    expect(screen.getByRole("menuitemcheckbox", { name: /조건 일치 1/ })).toBeTruthy();
    expect(screen.getByRole("menuitemcheckbox", { name: /차단 1/ })).toBeTruthy();
    expect(screen.getByText(/서버의 최신순 페이지 안에서 제작 적합성을 다시 계산해요/))
      .toBeTruthy();

    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /차단 1/ }));
    expect(screen.getAllByTestId("fit-card").map((element) => element.textContent))
      .toEqual(["Blocked"]);

    fireEvent.keyDown(screen.getByRole("button", { name: /차단 1/ }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /전체 2/ }));
    fireEvent.change(screen.getByLabelText("불러온 마켓 결과 안에서 검색"), {
      target: { value: "ready" },
    });
    expect(screen.getAllByTestId("fit-card").map((element) => element.textContent))
      .toEqual(["Ready"]);
  });

  it("shows a derived reason line per card and loads the picked card into the scene preview", () => {
    const ready = record(
      "Ready",
      "123e4567-e89b-42d3-a456-426614174001",
      "1.0.0",
      "2026-08-01T01:00:00.000Z",
    );
    const blocked = record(
      "Blocked",
      "123e4567-e89b-42d3-a456-426614174002",
      "9.0.0",
      "2026-09-01T01:00:00.000Z",
    );
    useProfile.mockReturnValue({
      profile: mergeMarketProductionProfile(DEFAULT_MARKET_PRODUCTION_PROFILE, {
        studioVersion: "1.4.0",
      }),
      hydrated: true,
      persistenceAvailable: true,
      updateProfile: vi.fn(),
      replaceProfile: vi.fn(),
      resetProfile: vi.fn(),
    });
    useResources.mockReturnValue({
      items: [blocked, ready],
      loading: false,
      loadingMore: false,
      error: null,
      loadMoreError: null,
      hasMore: false,
      stale: false,
      staleSavedAt: null,
      loadMore: vi.fn(),
      reload: vi.fn(),
    });

    render(<MemoryRouter><MarketFitLabPage /></MemoryRouter>);

    // 이유 한 줄은 평가 체크 문장에서만 도출된다 (조건 일치=통과 문장, 차단=첫 차단 체크).
    expect(screen.getAllByText(/상업 작품 사용이 허용된 사용권이에요/).length)
      .toBeGreaterThan(0);
    expect(screen.getAllByText(/Studio 버전 — Studio v9\.0\.0 이상이 필요해요/).length)
      .toBeGreaterThan(0);

    // 미리보기는 정렬 1위(조건 일치) 결과에서 시작한다.
    expect(screen.getByRole("heading", { name: "장면에 올려보기" })).toBeTruthy();
    expect(screen.getByRole("img", { name: /Ready 리소스를 겹친 합성 미리보기/ }))
      .toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Blocked 장면에 올려보기" }));
    expect(screen.getByRole("img", { name: /Blocked 리소스를 겹친 합성 미리보기/ }))
      .toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Blocked 장면에 올려보는 중" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("supports ?slug=<packageId> from MarketResourceCard and ?slug=<uuid> deep links", () => {
    const ready = record(
      "Ready",
      "123e4567-e89b-42d3-a456-426614174001",
      "1.0.0",
      "2026-08-01T01:00:00.000Z",
    );
    const blocked = record(
      "Blocked",
      "123e4567-e89b-42d3-a456-426614174002",
      "9.0.0",
      "2026-09-01T01:00:00.000Z",
    );
    const deepLinked = record(
      "DeepLinked",
      "123e4567-e89b-42d3-a456-426614174099",
      "1.0.0",
      "2026-09-02T01:00:00.000Z",
    );

    useProfile.mockReturnValue({
      profile: mergeMarketProductionProfile(DEFAULT_MARKET_PRODUCTION_PROFILE, {
        studioVersion: "1.4.0",
      }),
      hydrated: true,
      persistenceAvailable: true,
      updateProfile: vi.fn(),
      replaceProfile: vi.fn(),
      resetProfile: vi.fn(),
    });
    useResources.mockReturnValue({
      items: [ready, blocked],
      loading: false,
      loadingMore: false,
      error: null,
      loadMoreError: null,
      hasMore: false,
      stale: false,
      staleSavedAt: null,
      loadMore: vi.fn(),
      reload: vi.fn(),
    });

    const first = render(
      <MemoryRouter initialEntries={[`/market/fit-lab?slug=${encodeURIComponent(blocked.packageId)}`]}>
        <MarketFitLabPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("img", { name: /Blocked 리소스를 겹친 합성 미리보기/ })).toBeTruthy();
    expect(useDetail).toHaveBeenCalledWith(undefined);
    first.unmount();

    useDetail.mockReturnValueOnce({
      record: deepLinked,
      loading: false,
      error: null,
      notFound: false,
      staleSavedAt: null,
      reload: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={[`/market/fit-lab?slug=${deepLinked.id}`]}>
        <MarketFitLabPage />
      </MemoryRouter>,
    );
    expect(useDetail).toHaveBeenCalledWith(deepLinked.id);
    expect(screen.getByRole("img", { name: /DeepLinked 리소스를 겹친 합성 미리보기/ })).toBeTruthy();
  });

  it("wires the active ?project= into 1-click apply and material-shelf CTAs on the preview", () => {
    const ready = record(
      "Ready",
      "123e4567-e89b-42d3-a456-426614174001",
      "1.0.0",
      "2026-08-01T01:00:00.000Z",
    );
    useProfile.mockReturnValue({
      profile: mergeMarketProductionProfile(DEFAULT_MARKET_PRODUCTION_PROFILE, {
        studioVersion: "1.4.0",
      }),
      hydrated: true,
      persistenceAvailable: true,
      updateProfile: vi.fn(),
      replaceProfile: vi.fn(),
      resetProfile: vi.fn(),
    });
    useResources.mockReturnValue({
      items: [ready],
      loading: false,
      loadingMore: false,
      error: null,
      loadMoreError: null,
      hasMore: false,
      stale: false,
      staleSavedAt: null,
      loadMore: vi.fn(),
      reload: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={["/market/fit?project=proj-fit-9"]}>
        <MarketFitLabPage />
      </MemoryRouter>,
    );

    const applyHref = screen.getByTestId("fit-scene-apply-studio-cta").getAttribute("href") ?? "";
    expect(applyHref).toContain("project=proj-fit-9");
    expect(applyHref).toContain(`installMarketResource=${ready.id}`);
    expect(applyHref).toContain(encodeURIComponent(`/market/fit?slug=${ready.id}`));
    expect(screen.getByTestId("fit-scene-open-shelf-link").getAttribute("href")).toBe(
      `/studio/assets?project=proj-fit-9&view=library&resource=${ready.id}`,
    );
    expect(screen.getByTestId("fit-scene-save-library-cta").tagName).toBe("BUTTON");
  });

  it("passes effectiveProfile to MarketProductionProfileEditor and clears rigPreset on manual edit", () => {
    const updateProfile = vi.fn();
    useProfile.mockReturnValue({
      profile: DEFAULT_MARKET_PRODUCTION_PROFILE,
      hydrated: true,
      persistenceAvailable: true,
      updateProfile,
      replaceProfile: vi.fn(),
      resetProfile: vi.fn(),
    });
    useResources.mockReturnValue({
      items: [record("Ready", "123e4567-e89b-42d3-a456-426614174001", "1.0.0", "2026-08-01T01:00:00.000Z")],
      loading: false,
      loadingMore: false,
      error: null,
      loadMoreError: null,
      hasMore: false,
      stale: false,
      staleSavedAt: null,
      loadMore: vi.fn(),
      reload: vi.fn(),
    });

    render(<MemoryRouter initialEntries={["/market/fit"]}><MarketFitLabPage /></MemoryRouter>);
    fireEvent.click(screen.getByTestId("market-fit-rea-preset-ipad-m2-webgpu"));
    expect(screen.getByTestId("profile-editor-mock").getAttribute("data-engine")).toBe("webgpu");

    fireEvent.click(screen.getByRole("button", { name: "엔진 수동 변경" }));
    expect(updateProfile).toHaveBeenCalledWith({ engine: "webgl2" });
    expect(screen.getByTestId("market-fit-rea-preset-ipad-m2-webgpu").getAttribute("aria-pressed")).toBe("false");
  });

  it("resolves non-UUID starter catalog ?slug= without firing an invalid detail lookup", () => {
    useProfile.mockReturnValue({
      profile: DEFAULT_MARKET_PRODUCTION_PROFILE,
      hydrated: true,
      persistenceAvailable: true,
      updateProfile: vi.fn(),
      replaceProfile: vi.fn(),
      resetProfile: vi.fn(),
    });
    useResources.mockReturnValue({
      items: [],
      loading: false,
      loadingMore: false,
      error: null,
      loadMoreError: null,
      hasMore: false,
      stale: false,
      staleSavedAt: null,
      loadMore: vi.fn(),
      reload: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={["/market/fit-lab?slug=official%2Fbrush%2Fpro-real-g-pen"]}>
        <MarketFitLabPage />
      </MemoryRouter>,
    );
    expect(useDetail).toHaveBeenCalledWith(undefined);
    expect(screen.getByRole("img", { name: /웹툰 연재 표준 리얼 G펜 리소스를 겹친 합성 미리보기/ })).toBeTruthy();
  });

  it("opens MarketQuickPreviewDialog from result cards and runs interactive brush preview inside Fit Lab", () => {
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
    const ctx = {
      arc: vi.fn(),
      beginPath: vi.fn(),
      clearRect: vi.fn(),
      fill: vi.fn(),
      lineTo: vi.fn(),
      moveTo: vi.fn(),
      restore: vi.fn(),
      save: vi.fn(),
      stroke: vi.fn(),
    };
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      ((contextId: string) => (contextId === "2d" ? ctx as unknown as CanvasRenderingContext2D : null)) as typeof HTMLCanvasElement.prototype.getContext,
    );

    const ready = record(
      "Ready",
      "123e4567-e89b-42d3-a456-426614174001",
      "1.0.0",
      "2026-08-01T01:00:00.000Z",
    );
    useProfile.mockReturnValue({
      profile: DEFAULT_MARKET_PRODUCTION_PROFILE,
      hydrated: true,
      persistenceAvailable: true,
      updateProfile: vi.fn(),
      replaceProfile: vi.fn(),
      resetProfile: vi.fn(),
    });
    useResources.mockReturnValue({
      items: [ready],
      loading: false,
      loadingMore: false,
      error: null,
      loadMoreError: null,
      hasMore: false,
      stale: false,
      staleSavedAt: null,
      loadMore: vi.fn(),
      reload: vi.fn(),
    });

    try {
      render(
        <MemoryRouter initialEntries={["/market/fit-lab?slug=official%2Fbrush%2Fpro-real-g-pen"]}>
          <MarketFitLabPage />
        </MemoryRouter>,
      );

      expect(screen.getByTestId("market-interactive-preview-stage")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "직접 그어보기" }));
      expect(screen.getByRole("application", { name: /브러시 연습 캔버스/u })).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "Ready 미리보기" }));
      const dialog = screen.getByTestId("market-quick-preview-dialog");
      expect(dialog.hasAttribute("open")).toBe(true);
      expect(within(dialog).getByRole("heading", { name: "Ready" })).toBeTruthy();
    } finally {
      getContextSpy.mockRestore();
    }
  });
});
