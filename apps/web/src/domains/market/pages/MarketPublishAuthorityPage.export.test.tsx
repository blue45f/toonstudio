// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketPublishAuthorityPage } from "./MarketPublishAuthorityPage";
import { buildPublishPreflightCsv } from "./market-publish-preflight-csv";

const mocks = vi.hoisted(() => ({ session: vi.fn(), identity: vi.fn(), publish: vi.fn() }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ useSession: mocks.session }));
vi.mock("@/platform/creator-marketplace-client", () => ({
  getCreatorMarketplaceResourceIdentity: mocks.identity,
  publishCreatorMarketplaceResource: mocks.publish,
}));
vi.mock("../components/MarketplaceAuthoringWorkshop", () => ({
  MarketplaceAuthoringWorkshop: () => <input aria-label="테스트 워크숍 초안" />,
}));

function RouteProbe() {
  const location = useLocation();
  return <output data-testid="publish-loc">{`${location.pathname}${location.search}${location.hash}`}</output>;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockReturnValue({ ready: true, status: "authenticated", data: { user: { id: "owner-1", name: "작가A" } } });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MarketPublishAuthorityPage 사전 검수 URL 동기화 및 CSV 내보내기", () => {
  it("buildPublishPreflightCsv가 UTF-8 BOM과 수식 인젝션 방어를 적용한다", () => {
    const csv = buildPublishPreflightCsv({
      exportedAt: "2026-12-05T00:00:00.000Z",
      validatorTrackId: "c2pa-no-ai-royalty",
      validatorTrackLabel: "C2PA 순수 창작",
      licenseTierId: "studio-team-5seat",
      licenseTierLabel: "5인권",
      manifestState: "invalid",
      manifestMessage: "=위험메시지",
      sourceFileName: "@bad.json",
      updateTargetId: "",
      publishedReleaseId: "",
    });

    expect(csv.startsWith("\uFEFFfield,value\r\n")).toBe(true);
    expect(csv).toContain("manifestMessage,'=위험메시지");
    expect(csv).toContain("sourceFileName,'@bad.json");
  });

  it("트랙·라이선스 티어를 URL 쿼리에 동기화하고 사전 검수 CSV를 내려받는다", () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:preflight-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/market/publish?section=publish#market-publish-preparation"]}>
        <MarketPublishAuthorityPage />
        <RouteProbe />
      </MemoryRouter>,
    );

    const trackBtn = screen.getByTestId("market-publish-rea-track-c2pa-no-ai-royalty");
    const tierBtn = screen.getByTestId("market-publish-rea-tier-studio-team-5seat");
    const csvBtn = screen.getByTestId("market-publish-export-preflight-csv");
    expect(trackBtn.className).toContain("min-h-11");
    expect(tierBtn.className).toContain("min-h-11");
    expect(csvBtn.className).toContain("min-h-11");

    fireEvent.click(trackBtn);
    fireEvent.click(tierBtn);
    expect(screen.getByTestId("publish-loc").textContent).toBe(
      "/market/publish?section=publish&track=c2pa-no-ai-royalty&tier=studio-team-5seat#market-publish-preparation",
    );

    fireEvent.click(csvBtn);
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
