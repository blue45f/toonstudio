// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import { ChallengeSparkRemixBar } from "./ChallengeSparkRemixBar";
import { CreatorSerializationPaceBoard } from "./CreatorSerializationPaceBoard";
import {
  diagnosePaceForFreshIdeasHandoff,
  loadFreshIdeasBridgeEnvelope,
  resetFreshIdeasBridgeEnvelope,
} from "./fresh-ideas-spark-pace-bridge";
import { computePaceSummary, createInitialPaceState } from "./serialization-pace-model";
import { StudioFreshIdeasV2WorkbenchCard } from "./StudioFreshIdeasV2WorkbenchCard";

const { database } = vi.hoisted(() => {
  let value: string | null = null;
  return {
    database: {
      kvGet: vi.fn(async () => value),
      kvSet: vi.fn(async (_namespace: string, _key: string, raw: string) => {
        value = raw;
      }),
      reset: () => {
        value = null;
      },
    },
  };
});

vi.mock("../studio-local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
}));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetFreshIdeasBridgeEnvelope();
  database.reset();
  useI18n.setState({ lang: "ko" });
});

afterEach(cleanup);

describe("Fresh Ideas ↔ ChallengeSparkRemixBar ↔ CreatorSerializationPaceBoard 양방향 연동", () => {
  it("마감 페이스 상태(tight / steady / ahead)에 따라 병목 공정과 추천 렌즈·콘티 컷 수를 정확히 처방한다", () => {
    const tightState = { ...createInitialPaceState("weekly-60"), daysRemaining: 1 };
    const tightDiag = diagnosePaceForFreshIdeasHandoff(tightState, computePaceSummary(tightState));
    expect(tightDiag.paceStatus).toBe("tight");
    expect(tightDiag.recommendedCoreLensId).toBe("practical-playbook");
    expect(tightDiag.recommendedLensIndex).toBe(3);
    expect(tightDiag.recommendedCutCount).toBe(3);

    const aheadState = {
      ...createInitialPaceState("biweekly-50"),
      daysRemaining: 12,
      completedByStage: { storyboard: 50, bg3d: 50, ink: 45, color: 45, lettering: 40 },
    };
    const aheadDiag = diagnosePaceForFreshIdeasHandoff(aheadState, computePaceSummary(aheadState));
    expect(aheadDiag.paceStatus).toBe("ahead");
    expect(aheadDiag.recommendedCoreLensId).toBe("contrarian-take");
    expect(aheadDiag.recommendedCutCount).toBe(4);
  });

  it("ChallengeSparkRemixBar → Fresh Ideas 5렌즈 확장 → 콘티 생성 → CreatorSerializationPaceBoard +컷 반영 왕복이 동작한다", async () => {
    render(
      <MemoryRouter>
        <ChallengeSparkRemixBar
          challenge={{ id: "c-rain", title: "비 오는 정류장", theme: "마지막 버스를 놓친 밤" }}
        />
        <StudioFreshIdeasV2WorkbenchCard
          sourceTitle="기본 원고"
          sourceSummaryKo="기본 요약"
        />
        <CreatorSerializationPaceBoard />
      </MemoryRouter>,
    );

    // 1) ChallengeSparkRemixBar(긴장 모드) -> 5렌즈 시드로 확장
    fireEvent.click(screen.getByTestId("challenge-spark-mood-tension"));
    fireEvent.click(screen.getByTestId("challenge-spark-send-fresh-ideas-btn"));
    expect(screen.getByTestId("challenge-spark-fresh-ideas-status").textContent).toContain(
      "Fresh Ideas",
    );

    // 2) Fresh Ideas 워크벤치가 즉시 수신 배너를 띄우고 1클릭으로 챌린지 스파크를 가져온다
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-inbound-spark-row")).toBeTruthy());
    fireEvent.click(screen.getByTestId("fresh-ideas-import-spark-btn"));
    expect(screen.queryByTestId("fresh-ideas-inbound-spark-row")).toBeNull();
    expect(screen.getByTestId("fresh-ideas-mode-a-panel").textContent).toContain("비 오는 정류장");

    // 3) 연재 페이스 보드에서 인스타툰 8컷 선택(콘티 일부 차감) -> 페이스 맞춤 시드 전송 -> Fresh Ideas 수신
    fireEvent.click(screen.getByTestId("pace-preset-instatoon-8"));
    fireEvent.click(screen.getByTestId("pace-stage-dec-storyboard"));
    expect(screen.getByTestId("pace-stage-count-storyboard").textContent).toContain("6/8");
    fireEvent.click(screen.getByTestId("pace-send-fresh-ideas-btn"));
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-inbound-pace-row")).toBeTruthy());
    fireEvent.click(screen.getByTestId("fresh-ideas-import-pace-btn"));
    expect(screen.queryByTestId("fresh-ideas-inbound-pace-row")).toBeNull();

    // 4) Fresh Ideas에서 3컷 콘티 초안 생성 -> CreatorSerializationPaceBoard에 +3컷 반영 배너 수신 -> 반영 클릭 시 6/8 -> 8/8(상한 정규화)
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("pace-inbound-storyboard-banner")).toBeTruthy(),
    );
    fireEvent.click(screen.getByTestId("pace-apply-inbound-storyboard-btn"));
    expect(screen.getByTestId("pace-stage-count-storyboard").textContent).toContain("8/8");
    expect(screen.queryByTestId("pace-inbound-storyboard-banner")).toBeNull();
    expect(loadFreshIdeasBridgeEnvelope().storyboardToPace?.applied).toBe(true);
  });

  it("영문 로케일(en)에서 양방향 배너·처방이 활성화되어도 한글이 전혀 노출되지 않는다", async () => {
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter>
        <ChallengeSparkRemixBar
          challenge={{ id: "c-en", title: "Neon Station", theme: "Rainy midnight platform" }}
        />
        <StudioFreshIdeasV2WorkbenchCard
          sourceTitle="한국어 원고 제목"
          sourceSummaryKo="한국어 원고 요약"
        />
        <CreatorSerializationPaceBoard />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("challenge-spark-send-fresh-ideas-btn"));
    fireEvent.click(screen.getByTestId("pace-send-fresh-ideas-btn"));
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));

    await waitFor(() =>
      expect(screen.getByTestId("pace-inbound-storyboard-banner")).toBeTruthy(),
    );

    expect(screen.getByTestId("challenge-spark-remix-bar").textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("creator-serialization-pace-board").textContent).not.toMatch(
      /[가-힣]/u,
    );
  });
});
