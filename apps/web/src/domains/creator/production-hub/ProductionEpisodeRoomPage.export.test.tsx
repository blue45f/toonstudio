// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProductionEpisodeRoomPage } from "./ProductionEpisodeRoomPage";
import {
  buildProductionEpisodeRoomCsv,
  escapeEpisodeRoomCsvCell,
  parseHandoffGateParam,
  parseRedlineLayerParam,
} from "./production-episode-room-csv";

afterEach(() => {
  cleanup();
});

describe("ProductionEpisodeRoomPage deep-link & CSV export", () => {
  it("parses redline/gate query params and escapes formula prefixes with UTF-8 BOM", () => {
    expect(parseRedlineLayerParam("lighting-continuity")).toBe("lighting-continuity");
    expect(parseRedlineLayerParam("other")).toBe("anatomical-pose-fix");
    expect(parseHandoffGateParam("pd-art-dual-signoff")).toBe("pd-art-dual-signoff");
    expect(parseHandoffGateParam("other")).toBe("zero-blocking-threads");
    expect(escapeEpisodeRoomCsvCell("-컷질문")).toBe("'-컷질문");

    const csv = buildProductionEpisodeRoomCsv({
      projectTitle: "=샘플작품",
      episodeTitle: "12화",
      episodeState: "검수 중",
      readinessScore: 88,
      redlineLayer: "balloon-tail-lead",
      handoffGate: "pd-art-dual-signoff",
      clarifications: [],
      openChanges: [],
    });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=샘플작품");
    expect(csv).toContain("인계준비도:88");
    expect(csv).toContain("연습용 선택(승인 기준에 반영되지 않음)");
  });

  it("hydrates redline and gate selection from URL and exports episode CSV", async () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:episode-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter
        initialEntries={[
          "/production/projects/sample-project/episodes/episode-12?redline=lighting-continuity&gate=pd-art-dual-signoff",
        ]}
      >
        <Routes>
          <Route
            path="/production/projects/:projectId/episodes/:episodeId"
            element={<ProductionEpisodeRoomPage />}
          />
        </Routes>
      </MemoryRouter>,
    );

    const lightingBtn = await screen.findByTestId("episode-room-rea-layer-lighting-continuity");
    const dualBtn = screen.getByTestId("episode-room-rea-gate-pd-art-dual-signoff");
    expect(lightingBtn.closest("details")?.open).toBe(true);
    expect(lightingBtn.getAttribute("aria-pressed")).toBe("true");
    expect(dualBtn.getAttribute("aria-pressed")).toBe("true");

    // 링크 복사·CSV는 회차 제목 옆 더보기(⋯) 안에 있다. 두 번 안에 닿는다.
    expect(screen.queryByRole("button", { name: "회차 점검·질문 CSV" })).toBeNull();
    const roomMore = screen.getAllByRole("button", { name: "더보기" }).at(-1);
    if (!roomMore) throw new Error("회차 더보기 단추가 없어요");
    fireEvent.keyDown(roomMore, { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "회차 룸 링크 복사" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "회차 점검·질문 CSV" }));
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
