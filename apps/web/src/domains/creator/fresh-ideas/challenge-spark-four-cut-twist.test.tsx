// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import { ChallengeSparkRemixBar } from "./ChallengeSparkRemixBar";
import { resetFreshIdeasBridgeEnvelope } from "./fresh-ideas-spark-pace-bridge";
import { buildChallengeSparkPlan, SPARK_LENS_TWISTS } from "./challenge-spark-remix";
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

describe("ChallengeSpark 4컷(기·승·전·결) + 관점 비틀기 + Fresh Ideas 양방향 연동", () => {
  it("4컷 모드와 관점 비틀기 4종이 결정론적으로 기·승·전·결 4단계와 비율을 생성한다", () => {
    expect(SPARK_LENS_TWISTS).toHaveLength(4);
    const plan4 = buildChallengeSparkPlan({
      challenge: { id: "c-arc", title: "새벽 편의점", theme: "계산대 앞 1분" },
      moodId: "tension",
      cameraId: "closeup-twist",
      cutCount: 4,
      lensTwist: "contrarian",
      seed: 1,
    });
    expect(plan4.cutCount).toBe(4);
    expect(plan4.lensTwist).toBe("contrarian");
    expect(plan4.cuts).toHaveLength(4);
    expect(plan4.cuts.map((c) => c.stage)).toEqual(["setup", "rising", "turn", "cliffhanger"]);
    expect(plan4.ratioLabelKo).toContain("25% · 25% · 30% · 20%");
    expect(plan4.clipboardTextKo).toContain("4컷 기·승·전·결");
  });

  it("4컷 스파크 + 역발상 비틀기를 Fresh Ideas로 전달하면 4컷 콘티 모드로 자동 동기화된다", async () => {
    render(
      <MemoryRouter>
        <ChallengeSparkRemixBar
          challenge={{ id: "c-four", title: "옥상 정원", theme: "잠긴 문 너머의 불빛" }}
        />
        <StudioFreshIdeasV2WorkbenchCard sourceTitle="기본 원고" sourceSummaryKo="기본 요약" />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("challenge-spark-cut-count-4"));
    fireEvent.click(screen.getByTestId("challenge-spark-twist-contrarian"));
    expect(screen.getByTestId("challenge-spark-cut-4")).toBeTruthy();

    fireEvent.click(screen.getByTestId("challenge-spark-send-fresh-ideas-btn"));
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-inbound-spark-row")).toBeTruthy());
    fireEvent.click(screen.getByTestId("fresh-ideas-import-spark-btn"));

    expect(screen.getByTestId("fresh-ideas-mode-a-panel").textContent).toContain("옥상 정원");
    expect(
      screen.getByTestId("fresh-ideas-storyboard-cut-count-4").getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("영문 로케일(en)에서 4컷 + 관점 비틀기 활성화 시 한글이 전혀 노출되지 않는다", () => {
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter>
        <ChallengeSparkRemixBar
          challenge={{ id: "c-en-4", title: "Midnight Arcade", theme: "Last coin in the slot" }}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("challenge-spark-cut-count-4"));
    fireEvent.click(screen.getByTestId("challenge-spark-twist-hidden-detail"));
    fireEvent.click(screen.getByTestId("challenge-spark-send-fresh-ideas-btn"));

    expect(screen.getByTestId("challenge-spark-remix-bar").textContent).not.toMatch(/[가-힣]/u);
  });
});
