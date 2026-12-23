// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "../editorial-remix/lenses/source-thesis-deconstruct";
import { generateFiveOrthogonalLenses } from "../editorial-remix/lenses/orthogonal-lenses";
import {
  clearPendingMotionSeasonArcSeed,
  peekPendingMotionSeasonArcSeed,
  stagePendingMotionSeasonArcSeed,
} from "../editorial-remix/pacing/motion-season-arc-bridge";
import { runFreshIdeasModeCWorkflow } from "../editorial-remix/channel-drafts/distribution-quality";
import { buildSerializedArcBiblePack } from "../editorial-remix/pacing/season-arc-bible";

import { MotionWebtoonEditor } from "./MotionWebtoonEditor";
import { MotionWebtoonPage } from "./MotionWebtoonPage";
import type { MotionEpisode } from "./motion-webtoon-model";
import { serializeMotionSeasonArchive } from "./motion-webtoon-series-manager";
import { loadMotionEpisode, saveMotionEpisode } from "./motion-webtoon-storage";

function makeEpisodeWithIssues(): MotionEpisode {
  return {
    id: "ep-full-1",
    titleKo: "왕궁 탈출 1화",
    titleEn: "Palace Escape Ep.1",
    characters: [{ id: "char-1", nameKo: "아린", nameEn: "Arin", presetId: "narrator" }],
    cuts: [
      {
        id: "cut-a",
        imageUrl: "data:image/png;base64,AAA1",
        altKo: "컷 1",
        altEn: "Cut 1",
        direction: { cameraMove: "zoom-in", durationSeconds: 6, intensity: 0.5 },
        transitionIn: "fade",
        bgm: { sceneMood: "tension", crossfadeSeconds: 2, duckingDb: -9 },
        dialogues: [
          { id: "dlg-a", text: "문을 열어!", characterId: "char-1", startOffsetSeconds: 1 },
        ],
      },
      {
        id: "cut-b",
        imageUrl: "data:image/png;base64,AAA2",
        altKo: "컷 2",
        altEn: "Cut 2",
        direction: { cameraMove: "pan-left", durationSeconds: 5, intensity: 0.4 },
        transitionIn: "cut",
        bgm: { sceneMood: "battle", crossfadeSeconds: 1 },
        dialogues: [
          // 0dB 덕킹 + 범위 밖 오프셋(8s) -> 자동 보정 대상 2건
          { id: "dlg-b", text: "지금 뛰어!", characterId: "char-1", startOffsetSeconds: 8 },
        ],
      },
    ],
  };
}

function makeFourEpisodeArc() {
  const bundle = ingestFreshIdeasSources([
    {
      id: "src-season-1",
      title: "성채의 불꽃",
      kind: "article",
      content: "4부작 연재 아크 전 회차를 모션 웹툰 시즌 작업대로 즉시 동기화한다.",
    },
  ]);
  const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
  const modeC = runFreshIdeasModeCWorkflow({
    lenses,
    sourceTitle: "성채의 불꽃",
    targetPersonaKo: "주간 웹툰 연재 PD 및 메인 연출가",
    seriesPartCount: 4,
  });
  return buildSerializedArcBiblePack({
    modeC,
    lenses,
    sourceTitle: "성채의 불꽃",
    cutCountOption: 3,
  });
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearPendingMotionSeasonArcSeed();
  window.history.replaceState(null, "", window.location.pathname);
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearPendingMotionSeasonArcSeed();
  window.history.replaceState(null, "", window.location.pathname);
});

describe("Full-Episode & Multi-Episode Series Suite", () => {
  it("에디터에서 컷 복제·순서 이동·일괄 프리셋·프리플라이트 QA 자동 보정 및 되돌리기가 동작한다", () => {
    let latest: MotionEpisode = makeEpisodeWithIssues();
    render(
      <MotionWebtoonEditor
        initialEpisode={makeEpisodeWithIssues()}
        onChange={(ep) => {
          latest = ep;
        }}
      />,
    );

    expect(screen.getByTestId("mw-master-qa-score").textContent).toContain("80");

    // 1. 출고 이슈 2건 자동 보정 -> 준비도 100점 + 되돌리기 복원
    fireEvent.click(screen.getByTestId("mw-master-qa-autofix-btn"));
    expect(screen.getByTestId("mw-master-qa-score").textContent).toContain("100");
    expect(latest.cuts[1]?.bgm.duckingDb).toBe(-6);
    expect(latest.cuts[1]?.dialogues[0]?.startOffsetSeconds).toBe(4.5);

    fireEvent.click(screen.getByTestId("mw-episode-batch-undo-btn"));
    expect(screen.getByTestId("mw-master-qa-score").textContent).toContain("80");

    // 2. 1컷 아래로 이동 + 컷 복제
    fireEvent.click(screen.getByTestId("mw-cut-move-down-0"));
    expect(latest.cuts.map((c) => c.id)).toEqual(["cut-b", "cut-a"]);

    fireEvent.click(screen.getByTestId("mw-cut-duplicate-0"));
    expect(latest.cuts).toHaveLength(3);

    // 3. 숏폼 쾌속(3.5초) 일괄 프리셋 적용
    fireEvent.click(screen.getByTestId("mw-batch-preset-shorts-snappy"));
    expect(latest.cuts.every((c) => c.direction.durationSeconds === 3.5)).toBe(true);
  });

  it("시즌 매니저에서 다음 화(2화) 생성·회차 전환·시즌 JSON 복원·되돌리기가 동작하고 영문 한글 잔존이 없다", async () => {
    const ep1 = makeEpisodeWithIssues();
    saveMotionEpisode(ep1);

    render(<MotionWebtoonPage />);

    // 1. 다음 화 이어쓰기 -> '왕궁 탈출 2화' 생성 및 캐릭터 승계
    fireEvent.click(screen.getByTestId("mw-series-next-episode-btn"));
    const titleInput = screen.getByPlaceholderText("회차 제목") as HTMLInputElement;
    expect(titleInput.value).toBe("왕궁 탈출 2화");
    expect(screen.getByTestId("mw-series-summary-badge").textContent).toContain("총 2화");

    // 2. 외부 시즌 JSON 아카이브 업로드 복원 + 1클릭 되돌리기
    const externalEp: MotionEpisode = {
      id: "ep-season-ext-3",
      titleKo: "외전 특별편",
      titleEn: "Special Side Story",
      characters: [{ id: "char-s", nameKo: "세라", nameEn: "Sera", presetId: "narrator" }],
      cuts: [
        {
          id: "cut-s1",
          imageUrl: "data:image/png;base64,BBB",
          altKo: "컷 1",
          altEn: "Cut 1",
          direction: { cameraMove: "static", durationSeconds: 4, intensity: 0.4 },
          transitionIn: "fade",
          bgm: { sceneMood: "romance", crossfadeSeconds: 2, duckingDb: -6 },
          dialogues: [
            { id: "dlg-s1", text: "특별편 시작!", characterId: "char-s", startOffsetSeconds: 0.5 },
          ],
        },
      ],
    };
    const archiveJson = serializeMotionSeasonArchive({
      episodes: [externalEp],
      activeEpisodeId: externalEp.id,
      aspectRatio: "9:16",
      scrollRig: "spring-balloon-physics",
      syncPacing: "viewport-dwell-trigger",
    });

    const jsonFile = new File([archiveJson], "season.json", { type: "application/json" });
    fireEvent.change(screen.getByLabelText("시즌 백업 JSON 파일 가져오기"), {
      target: { files: [jsonFile] },
    });

    await waitFor(() => {
      expect((screen.getByPlaceholderText("회차 제목") as HTMLInputElement).value).toBe(
        "외전 특별편",
      );
    });
    expect(window.location.search).toContain("aspect=9%3A16");

    fireEvent.click(screen.getByTestId("mw-series-undo-import-btn"));
    expect((screen.getByPlaceholderText("회차 제목") as HTMLInputElement).value).toBe(
      "왕궁 탈출 2화",
    );

    // 3. 영문 로케일 순수성 검사 (시리즈 매니저 & 마스터 바)
    act(() => {
      useI18n.setState({ lang: "en" });
    });
    fireEvent.change(screen.getByTestId("mw-series-episode-select"), {
      target: { value: ep1.id },
    });
    const seriesBar = screen.getByTestId("mw-series-manager-bar");
    const masterBar = screen.getByTestId("mw-episode-master-qa-bar");
    expect(/[가-힣]/u.test(seriesBar.textContent ?? "")).toBe(false);
    expect(/[가-힣]/u.test(masterBar.textContent ?? "")).toBe(false);
  });

  it("5-Lens 4부작 연재 아크가 예약되면 수신 배너에서 전 회차(12컷·A→B 포커스)를 일괄 불러오고 되돌린다", () => {
    const arc4 = makeFourEpisodeArc();
    render(<MotionWebtoonPage />);

    act(() => {
      stagePendingMotionSeasonArcSeed(arc4);
    });

    expect(screen.getByTestId("mw-series-pending-arc-banner").textContent).toContain("4부작");
    expect((document.getElementById("motion-series") as HTMLDetailsElement).open).toBe(true);

    // 영문 모드에서도 예약 배너 한글 누출이 없어야 한다
    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(
      /[가-힣]/u.test(screen.getByTestId("mw-series-pending-arc-banner").textContent ?? ""),
    ).toBe(false);
    act(() => {
      useI18n.setState({ lang: "ko" });
    });

    fireEvent.click(screen.getByTestId("mw-series-import-pending-arc-btn"));
    expect(peekPendingMotionSeasonArcSeed()).toBeNull();
    expect(screen.queryByTestId("mw-series-pending-arc-banner")).toBeNull();
    expect(window.location.search).toContain("aspect=9%3A16");
    expect(screen.getByTestId("mw-camera-focus-readout").textContent).not.toBe(
      "A(50%,50%) → B(50%,50%)",
    );

    fireEvent.click(screen.getByTestId("mw-series-undo-import-btn"));
    expect((screen.getByPlaceholderText("회차 제목") as HTMLInputElement).value).toBe("새 회차");
  });
  it("저장 실패 후 재시도와 같은 아크 재수신에서 기존 회차를 지키고 되돌리기는 새 회차에만 적용한다", () => {
    render(<MotionWebtoonPage />);
    const arc = makeFourEpisodeArc();
    act(() => { stagePendingMotionSeasonArcSeed(arc); });
    const pending = peekPendingMotionSeasonArcSeed();
    if (!pending) throw new Error("Missing staged test arc");
    const [first, second] = pending.episodes;
    if (!first || !second) throw new Error("Missing episode fixture");
    const originalSet = Storage.prototype.setItem;
    const failure = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key.endsWith(`:episode:${second.id}`)) throw new DOMException("quota", "QuotaExceededError");
      originalSet.call(this, key, value);
    });
    const clickImport = () => fireEvent.click(screen.getByTestId("mw-series-import-pending-arc-btn"));
    try { clickImport(); } finally { failure.mockRestore(); }
    expect(peekPendingMotionSeasonArcSeed()?.seedId).toBe(pending.seedId);
    expect(loadMotionEpisode(first.id)).toBeNull();
    expect(loadMotionEpisode(second.id)).toBeNull();
    expect(screen.getByPlaceholderText("회차 제목")).toHaveProperty("value", "새 회차");

    clickImport();
    expect(peekPendingMotionSeasonArcSeed()).toBeNull();
    const firstEdited = { ...first, titleKo: "보존할 첫 회차", cuts: first.cuts.slice(0, 1) };
    const secondEdited = { ...second, titleKo: "보존할 두 번째 회차", cuts: second.cuts.slice(0, 2) };
    fireEvent.change(screen.getByPlaceholderText("회차 제목"), { target: { value: firstEdited.titleKo } });
    cleanup();
    saveMotionEpisode(firstEdited);
    saveMotionEpisode(secondEdited);
    saveMotionEpisode(firstEdited);
    render(<MotionWebtoonPage />);
    act(() => { stagePendingMotionSeasonArcSeed(arc); });
    clickImport();
    expect(loadMotionEpisode(first.id)).toEqual(firstEdited);
    expect(loadMotionEpisode(second.id)).toEqual(secondEdited);
    expect(loadMotionEpisode(`${first.id}-copy-2`)?.cuts).toEqual(first.cuts);
    const laterEdit = { ...secondEdited, titleKo: "되돌리기 직전 수정" };
    saveMotionEpisode(laterEdit);
    fireEvent.click(screen.getByTestId("mw-series-undo-import-btn"));
    expect(loadMotionEpisode(first.id)).toEqual(firstEdited);
    expect(loadMotionEpisode(second.id)).toEqual(laterEdit);
    expect(loadMotionEpisode(`${first.id}-copy-2`)).toBeNull();
  });

});
