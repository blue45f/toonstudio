// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HiringPositionsPage } from "./HiringPositionsPage";
import { buildHiringEscrowBudgetCsv, buildHiringPositionsCsv } from "./hiring-positions-csv";
import { emptyTerms } from "./hiring-form-values";
import { api } from "@/platform/api";

vi.mock("@/platform/api", () => ({ api: { get: vi.fn() }, getApiErrorMessage: async () => "연결 실패" }));
vi.mock("./HiringSlotEditor", () => ({ HiringTermsView: () => <div>모집 조건</div> }));

const get = vi.mocked(api.get);

function RouteProbe() {
  const location = useLocation();
  return <output data-testid="hiring-route">{`${location.pathname}${location.search}`}</output>;
}

beforeEach(() => {
  get.mockReset();
  get.mockResolvedValue({
    items: [{ id: "pos-1", postId: "post-1", postTitle: "선화 어시 모집", revision: 2, terms: emptyTerms() }],
    next: null,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("HiringPositionsPage 단가 URL 동기화 및 에스크로·모집자리 CSV", () => {
  it("buildHiringEscrowBudgetCsv와 buildHiringPositionsCsv가 UTF-8 BOM 및 수식 방어를 적용한다", () => {
    const escrowCsv = buildHiringEscrowBudgetCsv({
      exportedAt: "2026-12-06T00:00:00.000Z",
      roleKey: "lineart-assist",
      roleLabel: "=위험라벨",
      unitKrw: 12000,
      cutCount: 70,
    });
    expect(escrowCsv.startsWith("\uFEFFstage,key,amountKrw,note\r\n")).toBe(true);
    expect(escrowCsv).toContain("preset,lineart-assist,12000,'=위험라벨 (70 cuts)");
    expect(escrowCsv).toContain("total,100%,840000,Episode total KRW");

    const posCsv = buildHiringPositionsCsv([
      { id: "pos-1", postId: "post-1", postTitle: "@위험공고명", revision: 1, terms: emptyTerms() },
    ]);
    expect(posCsv.startsWith("\uFEFFpositionId,postId,postTitle,revision")).toBe(true);
    expect(posCsv).toContain("pos-1,post-1,'@위험공고명,1");
  });

  it("직무 단가·컷수 선택을 URL에 동기화하고 견적 및 모집자리 CSV를 내려받는다", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:hiring-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/collaborate/positions"]}>
        <HiringPositionsPage />
        <RouteProbe />
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { name: "선화 어시 모집" });

    fireEvent.click(screen.getByTestId("hiring-rate-role-bg3d-lt-artist"));
    fireEvent.click(screen.getByTestId("hiring-rate-cuts-85"));
    expect(screen.getByTestId("hiring-route").textContent).toBe(
      "/collaborate/positions?rateRole=bg3d-lt-artist&cuts=85",
    );

    fireEvent.click(screen.getByTestId("hiring-export-escrow-csv"));
    fireEvent.click(screen.getByTestId("hiring-export-positions-csv"));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(2);
    expect(clickSpy).toHaveBeenCalledTimes(2);
  });
});
