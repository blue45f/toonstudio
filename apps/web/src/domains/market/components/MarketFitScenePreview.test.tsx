// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { subscribeAuthModalRequests } from "@/domains/auth/public/session/auth-modal-intent";
import {
  SessionContext,
  type SessionContextValue,
} from "@/domains/auth/public/session/auth-session-store";

import { useMarketLibrary } from "../hooks/use-market-library";
import {
  DEFAULT_MARKET_PRODUCTION_PROFILE,
  evaluateMarketProductionFit,
  mergeMarketProductionProfile,
} from "../models/market-production-fit";

import { MarketFitScenePreview } from "./MarketFitScenePreview";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

const commerce = vi.hoisted(() => ({
  loading: false,
  isPaidMode: false,
  defaultPriceKrw: null as number | null,
}));

vi.mock("../hooks/use-commerce-config", () => ({
  useCommerceConfig: () => ({
    config: commerce.defaultPriceKrw === null ? null : { defaultMarketPriceKrw: commerce.defaultPriceKrw },
    isPaidMode: commerce.isPaidMode,
    loading: commerce.loading,
    failed: false,
  }),
}));

vi.mock("../hooks/use-market-library", () => ({
  useMarketLibrary: vi.fn(() => ({
    isAcquired: () => false,
    acquireResourceWithOutcome: vi.fn(async () => ({ state: "confirmed", current: true })),
  })),
}));

const mockedUseMarketLibrary = vi.mocked(useMarketLibrary);

const completeProfile = mergeMarketProductionProfile(DEFAULT_MARKET_PRODUCTION_PROFILE, {
  studioVersion: "1.4.0",
});

function paletteRecord(): CreatorMarketplaceResourceRecord {
  return {
    schemaVersion: 1,
    packageId: "original/palette/noir-blossom",
    name: "느와르 블라썸 팔레트",
    description: "밤의 도시 무드 팔레트",
    kind: "palette",
    resourceVersion: "1.1.0",
    minimumStudioVersion: "1.0.0",
    tags: ["야경"],
    license: "cc0-1.0",
    attributionText: "",
    containsAi: false,
    provenance: { origin: "original", authoredByPublisher: true },
    compatibility: { engines: ["canvas2d"] },
    entries: [{
      id: "palette/noir-blossom",
      kind: "palette",
      name: "느와르 블라썸",
      delivery: {
        mode: "portable-json",
        mediaType: "application/vnd.toonstudio.palette+json",
        payload: {
          schemaVersion: 1,
          resourceKind: "palette",
          runtime: "studio-palette-v1",
          definition: { colors: ["#1a1a2e", "#e94560"] },
        },
        byteSize: 80,
        sha256: "a".repeat(64),
      },
    }],
    id: "123e4567-e89b-42d3-a456-426614174000",
    manifestHash: "b".repeat(64),
    manifestByteSize: 256,
    publisher: { id: "author-1", name: "테스트 작가", avatar: null },
    createdAt: "2026-07-27T01:00:00.000Z",
    updatedAt: "2026-08-01T01:00:00.000Z",
    isOwner: false,
    access: "free",
  } as CreatorMarketplaceResourceRecord;
}

function filterRecord(): CreatorMarketplaceResourceRecord {
  return {
    ...paletteRecord(),
    packageId: "original/filter/moonlight",
    name: "문라이트 필터",
    kind: "filter",
    entries: [{
      id: "filter/moonlight",
      kind: "filter",
      name: "문라이트",
      delivery: {
        mode: "portable-json",
        mediaType: "application/vnd.toonstudio.filter+json",
        payload: {
          schemaVersion: 1,
          resourceKind: "filter",
          runtime: "studio-filter-v1",
          definition: {
            engine: "css-filter",
            values: { brightness: 1.1, saturate: 0.8 },
          },
        },
        byteSize: 96,
        sha256: "c".repeat(64),
      },
    }],
  } as CreatorMarketplaceResourceRecord;
}

afterEach(() => {
  cleanup();
  commerce.loading = false;
  commerce.isPaidMode = false;
  commerce.defaultPriceKrw = null;
  mockedUseMarketLibrary.mockReturnValue({
    isAcquired: () => false,
    acquireResourceWithOutcome: vi.fn(async () => ({ state: "confirmed", current: true })),
  } as unknown as ReturnType<typeof useMarketLibrary>);
});

describe("MarketFitScenePreview", () => {
  it("layers the marketplace cover over the default real scene and shows the fit reason", () => {
    const record = paletteRecord();
    const evaluation = evaluateMarketProductionFit(record, completeProfile);
    const { container } = render(
      <MarketFitScenePreview record={record} evaluation={evaluation} />,
    );

    expect(screen.getByRole("heading", { name: "장면에 올려보기" })).toBeTruthy();
    expect(screen.getByText("느와르 블라썸 팔레트")).toBeTruthy();
    expect(screen.getByText(/상업 작품 사용이 허용된 사용권이에요/)).toBeTruthy();

    const stage = screen.getByRole("img", { name: /합성 미리보기/ });
    const baseImage = stage.querySelector("img");
    expect(baseImage?.getAttribute("src"))
      .toBe("/assets/studio/backgrounds/webtoon_creator_room.png");

    const coverLayer = screen.getByTestId("fit-scene-cover-layer");
    expect(coverLayer.style.opacity).toBe("0.65");
    expect(container.querySelectorAll("img")).not.toHaveLength(0);
  });

  it("swaps the background scene image from the picker", () => {
    const record = paletteRecord();
    const evaluation = evaluateMarketProductionFit(record, completeProfile);
    render(<MarketFitScenePreview record={record} evaluation={evaluation} />);

    const neonChip = screen.getByRole("button", { name: /네온 골목/ });
    fireEvent.click(neonChip);

    expect(neonChip.getAttribute("aria-pressed")).toBe("true");
    const stage = screen.getByRole("img", { name: /합성 미리보기/ });
    expect(stage.querySelector("img")?.getAttribute("src"))
      .toBe("/assets/studio/backgrounds/webtoon_neon_alley.png");
  });

  it("drives the overlay opacity and size from the sliders", () => {
    const record = paletteRecord();
    const evaluation = evaluateMarketProductionFit(record, completeProfile);
    render(<MarketFitScenePreview record={record} evaluation={evaluation} />);

    const opacitySlider = screen.getByLabelText(/소재 투명도/);
    const scaleSlider = screen.getByLabelText(/레이어 크기/);
    expect(opacitySlider.className).toContain("h-11");
    expect(scaleSlider.className).toContain("h-11");

    fireEvent.change(opacitySlider, { target: { value: "30" } });
    expect(screen.getByTestId("fit-scene-cover-layer").style.opacity).toBe("0.3");

    fireEvent.change(scaleSlider, { target: { value: "50" } });
    const coverBox = screen.getByTestId("fit-scene-cover-layer").firstElementChild;
    expect((coverBox as HTMLElement | null)?.style.width).toBe("50%");
  });

  it("applies a filter resource's real parameters to the scene image itself", () => {
    const record = filterRecord();
    const evaluation = evaluateMarketProductionFit(record, completeProfile);
    render(<MarketFitScenePreview record={record} evaluation={evaluation} />);

    const filterLayer = screen.getByTestId("fit-scene-filter-layer");
    expect(filterLayer.getAttribute("src"))
      .toBe("/assets/studio/backgrounds/webtoon_creator_room.png");
    expect(filterLayer.style.filter).toBe("brightness(1.1) saturate(0.8)");
    expect(filterLayer.style.opacity).toBe("0.65");
    expect(screen.queryByTestId("fit-scene-cover-layer")).toBeNull();
    expect(screen.queryByLabelText(/레이어 크기/)).toBeNull();

    fireEvent.change(screen.getByLabelText(/소재 투명도/), { target: { value: "90" } });
    expect(filterLayer.style.opacity).toBe("0.9");
  });

  it("renders 1-click apply-to-manuscript and save-to-materials CTAs bound to the active project", () => {
    const record = paletteRecord();
    const evaluation = evaluateMarketProductionFit(record, completeProfile);
    render(
      <MarketFitScenePreview
        record={record}
        evaluation={evaluation}
        activeProjectId="proj-fit-1"
        activeProjectTitle="야경 연재작"
        studioTargetHref="/studio/p/proj-fit-1/d/doc-3"
      />,
    );

    expect(screen.getByTestId("market-fit-scene-handoff-bar").textContent).toContain("야경 연재작");
    const applyHref = screen.getByTestId("fit-scene-apply-studio-cta").getAttribute("href") ?? "";
    expect(applyHref).toContain("/studio/p/proj-fit-1/d/doc-3");
    expect(applyHref).toContain(`installMarketResource=${record.id}`);
    expect(applyHref).toContain("intent=apply-market-resource");
    expect(applyHref).toContain(encodeURIComponent(`/market/fit-lab?slug=${record.id}`));

    const shelfHref = screen.getByTestId("fit-scene-open-shelf-link").getAttribute("href") ?? "";
    expect(shelfHref).toBe(`/studio/assets?project=proj-fit-1&view=library&resource=${record.id}`);
    expect(screen.getByTestId("fit-scene-save-library-cta").tagName).toBe("BUTTON");
  });

  it("gates paid unacquired resources to detail/checkout and hides save-to-library", () => {
    const paidRecord = { ...paletteRecord(), catalog: { priceKrw: 3900 } };
    const evaluation = evaluateMarketProductionFit(paidRecord, completeProfile);
    render(<MarketFitScenePreview record={paidRecord} evaluation={evaluation} />);
    const cta = screen.getByTestId("fit-scene-apply-studio-cta");
    expect(cta.getAttribute("href")).toBe(`/market/resource/${paidRecord.id}`);
    expect(cta.textContent).toContain("상세에서 구매·적용");
    expect(screen.getByTestId("fit-scene-checkout-cta").getAttribute("href")).toBe(
      `/market/checkout/${paidRecord.id}`,
    );
    expect(screen.queryByTestId("fit-scene-save-library-cta")).toBeNull();

    // Paid unacquired palette swatches must not expose direct Studio handoff links.
    fireEvent.click(screen.getByRole("button", { name: "색상 체험" }));
    expect(screen.queryByRole("link", { name: /Studio에서 적용/u })).toBeNull();
  });

  it("fails closed while price is pending and exposes no live Studio link or save button", () => {
    commerce.loading = true;
    const record = paletteRecord();
    const evaluation = evaluateMarketProductionFit(record, completeProfile);
    render(<MarketFitScenePreview record={record} evaluation={evaluation} />);

    const cta = screen.getByTestId("fit-scene-apply-studio-cta");
    expect(cta.tagName).toBe("BUTTON");
    expect(cta).toHaveProperty("disabled", true);
    expect(cta.textContent).toContain("가격 확인 중…");
    expect(cta.getAttribute("href")).toBeNull();
    expect(screen.queryByTestId("fit-scene-save-library-cta")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "색상 체험" }));
    expect(screen.queryByRole("link", { name: /Studio에서 적용/u })).toBeNull();
  });

  it("wires selected multi-entry id, swatch Studio handoff, real stage cover, and canonical /market/fit returnPath", () => {
    const multiPalette: CreatorMarketplaceResourceRecord = {
      ...paletteRecord(),
      entries: [
        paletteRecord().entries[0]!,
        {
          id: "palette/dawn-mist",
          kind: "palette",
          name: "새벽 안개",
          delivery: {
            mode: "portable-json",
            mediaType: "application/vnd.toonstudio.palette+json",
            payload: {
              schemaVersion: 1,
              resourceKind: "palette",
              runtime: "studio-palette-v1",
              definition: { colors: ["#334455", "#ddeeff"] },
            },
            byteSize: 80,
            sha256: "d".repeat(64),
          },
        },
      ],
    };
    const evaluation = evaluateMarketProductionFit(multiPalette, completeProfile);
    render(
      <MarketFitScenePreview
        record={multiPalette}
        evaluation={evaluation}
        returnPath="/market/fit"
      />,
    );

    // Stage cover renders real MarketResourceCover (not null) in Cover view.
    expect(screen.getByTestId("fit-scene-stage-cover").querySelector("[data-market-kind-band='palette']")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "색상 체험" }));
    fireEvent.click(screen.getByRole("button", { name: "새벽 안개" }));

    const applyHref = screen.getByTestId("fit-scene-apply-studio-cta").getAttribute("href") ?? "";
    expect(applyHref).toContain(`installMarketEntry=${encodeURIComponent("palette/dawn-mist")}`);
    expect(applyHref).toContain(encodeURIComponent(`/market/fit?slug=${multiPalette.id}`));

    const swatchLinks = screen.getAllByRole("link", { name: /Studio/u });
    expect(swatchLinks.some((link) => {
      const href = link.getAttribute("href") ?? "";
      return href.includes(`installMarketEntry=${encodeURIComponent("palette/dawn-mist")}`)
        && href.includes(`installMarketColor=${encodeURIComponent("#334455")}`);
    })).toBe(true);
  });

  it("routes guests to sign-in instead of pretending to save to library", () => {
    const record = paletteRecord();
    const evaluation = evaluateMarketProductionFit(record, completeProfile);
    const guestSession: SessionContextValue = {
      data: null,
      ready: true,
      status: "unauthenticated",
      update: async () => null,
    };
    const receive = vi.fn();
    const stop = subscribeAuthModalRequests(receive);
    try {
      render(
        <SessionContext.Provider value={guestSession}>
          <MarketFitScenePreview record={record} evaluation={evaluation} />
        </SessionContext.Provider>,
      );
      fireEvent.click(screen.getByTestId("fit-scene-save-library-cta"));
      expect(receive).toHaveBeenCalledWith({
        reason: "protected-action",
        source: "market-resource-library",
        mode: "login",
      });
    } finally {
      stop();
    }
  });

  it("saves the resource for signed-in users and shows confirmed or error feedback honestly", async () => {
    const record = paletteRecord();
    const evaluation = evaluateMarketProductionFit(record, completeProfile);
    const signedInSession: SessionContextValue = {
      data: { user: { id: "user-1", name: "작가" }, token: null },
      ready: true,
      status: "authenticated",
      update: async () => null,
    };
    const acquireMock = vi.fn(async () => ({ state: "confirmed" as const, current: true }));
    mockedUseMarketLibrary.mockReturnValue({
      isAcquired: () => false,
      acquireResourceWithOutcome: acquireMock,
    } as unknown as ReturnType<typeof useMarketLibrary>);

    render(
      <SessionContext.Provider value={signedInSession}>
        <MarketFitScenePreview record={record} evaluation={evaluation} />
      </SessionContext.Provider>,
    );
    fireEvent.click(screen.getByTestId("fit-scene-save-library-cta"));
    await waitFor(() => expect(acquireMock).toHaveBeenCalledWith(record));
    expect(await screen.findByText(/내 소재함에 담았어요/)).toBeTruthy();

    cleanup();
    const rejectMock = vi.fn(async () => ({ state: "rejected" as const }));
    mockedUseMarketLibrary.mockReturnValue({
      isAcquired: () => false,
      acquireResourceWithOutcome: rejectMock,
    } as unknown as ReturnType<typeof useMarketLibrary>);
    render(
      <SessionContext.Provider value={signedInSession}>
        <MarketFitScenePreview record={record} evaluation={evaluation} />
      </SessionContext.Provider>,
    );
    fireEvent.click(screen.getByTestId("fit-scene-save-library-cta"));
    expect((await screen.findByRole("alert")).textContent).toContain("지금 바로 담지 못했어요");
  });

  it("mounts the interactive preview stage right above the handoff bar for palette and filter resources", () => {
    const palette = paletteRecord();
    const paletteEval = evaluateMarketProductionFit(palette, completeProfile);
    const { rerender } = render(
      <MarketFitScenePreview record={palette} evaluation={paletteEval} />,
    );

    const stage = screen.getByTestId("market-interactive-preview-stage");
    const handoffBar = screen.getByTestId("market-fit-scene-handoff-bar");
    expect(stage.compareDocumentPosition(handoffBar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "색상 체험" }));
    expect(screen.getAllByRole("button", { name: /색상 복사/u }).length).toBeGreaterThan(0);

    const filter = filterRecord();
    const filterEval = evaluateMarketProductionFit(filter, completeProfile);
    rerender(<MarketFitScenePreview record={filter} evaluation={filterEval} />);
    fireEvent.click(screen.getByRole("button", { name: "전후 비교" }));
    expect(screen.getByRole("slider", { name: "필터 전후 비교 슬라이더" })).toBeTruthy();
  });
});
