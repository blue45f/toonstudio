// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioScrollRhythmPanel } from "../StudioScrollRhythmPanel";
import { StudioScrollRhythmSfxStrip } from "../StudioScrollRhythmSfxStrip";
import {
  analyzeStudioScrollRhythm,
  deriveScrollRhythmReport,
  type ScrollRhythmEpisodeInput,
} from "../studio-scroll-rhythm";
import {
  buildScrollRhythmMinimap,
  buildScrollRhythmSfxMinimap,
} from "./studio-scroll-rhythm-minimap";

afterEach(() => cleanup());

const JUDGMENT_WORDS = ["좋음", "나쁨", "적정", "과밀", "권장", "주의", "위험", "개선 필요"] as const;

function makePlannerEpisode(
  episodeId: string,
  label: string,
  shots: ScrollRhythmEpisodeInput["shots"],
): ScrollRhythmEpisodeInput {
  return { episodeId, label, shots };
}

function sampleEpisodeWithSegments(): ScrollRhythmEpisodeInput {
  return makePlannerEpisode("ep-2", "2화", [
    {
      shotId: "s-1",
      beatId: "beat-1",
      order: 0,
      heightPx: 600,
      gapAfterPx: 100,
      dialogueRatio: 0.45,
      shotSize: "close-up",
    },
    {
      shotId: "s-2",
      beatId: "beat-2",
      order: 1,
      heightPx: 700,
      gapAfterPx: 140,
      dialogueRatio: 0.35,
      shotSize: "medium",
    },
    {
      shotId: "s-3",
      beatId: "beat-3",
      order: 2,
      heightPx: 900,
      gapAfterPx: 200,
      dialogueRatio: 0,
      shotSize: "wide",
    },
    {
      shotId: "s-4",
      beatId: "beat-4",
      order: 3,
      heightPx: 800,
      gapAfterPx: 160,
      dialogueRatio: 0,
      shotSize: "wide",
    },
    {
      shotId: "s-5",
      beatId: "beat-5",
      order: 4,
      heightPx: 500,
      gapAfterPx: 100,
      dialogueRatio: 0.2,
      shotSize: "medium",
    },
  ]);
}

describe("buildScrollRhythmMinimap", () => {
  it("0-기반과 1-기반 order 모두 1컷부터 연속 번호로 정규화하고 채움·간격 비율을 안전하게 클램프한다", () => {
    const zeroBased = deriveScrollRhythmReport([sampleEpisodeWithSegments()]).episodes[0]!;
    const modelZero = buildScrollRhythmMinimap(zeroBased);

    expect(modelZero.cuts.map((cut) => cut.cutNumber)).toEqual([1, 2, 3, 4, 5]);
    expect(modelZero.cuts.map((cut) => cut.bandKind)).toEqual([
      "above-average",
      "above-average",
      "silent",
      "silent",
      "dialogue",
    ]);
    expect(modelZero.cuts.map((cut) => cut.segmentMarker)).toEqual([
      "dialogue-above-average",
      "dialogue-above-average",
      "empty-run",
      "empty-run",
      null,
    ]);
    expect(modelZero.cuts.every((cut) => cut.dialogueFillPercent >= 0 && cut.dialogueFillPercent <= 100)).toBe(
      true,
    );
    expect(modelZero.cuts[0]?.dialogueFillPercent).toBe(100);
    expect(modelZero.cuts[2]?.dialogueFillPercent).toBe(0);
    expect(modelZero.cuts[2]?.gapSharePercent).toBeGreaterThan(0);

    // 1-기반 order(ReaderPreviewPanel 형태)도 1컷부터 시작하고 0.42 초과 비율이 100%를 넘지 않는다.
    const oneBased = deriveScrollRhythmReport([
      makePlannerEpisode("current", "현재 회차", [
        {
          shotId: "p1",
          beatId: "p1",
          order: 1,
          heightPx: 1_280,
          gapAfterPx: 48,
          dialogueRatio: 0.85,
          shotSize: "medium",
        },
        {
          shotId: "p2",
          beatId: "p2",
          order: 2,
          heightPx: 1_280,
          gapAfterPx: 48,
          dialogueRatio: 0.02,
          shotSize: "medium",
        },
      ]),
    ]).episodes[0]!;
    const modelOne = buildScrollRhythmMinimap(oneBased);

    expect(modelOne.cuts.map((cut) => cut.cutNumber)).toEqual([1, 2]);
    expect(modelOne.cuts[0]?.dialogueFillPercent).toBe(100);
    expect(modelOne.cuts[1]?.dialogueFillPercent).toBe(12);
  });

  it("구간 이동 목록을 컷 진행 순서대로 정렬하고 단일 컷·다중 컷 범위를 간결하게 표기한다", () => {
    const report = deriveScrollRhythmReport([
      makePlannerEpisode("ep-order", "순서 회차", [
        {
          shotId: "c1",
          beatId: "b1",
          order: 0,
          heightPx: 600,
          gapAfterPx: 100,
          dialogueRatio: 0,
          shotSize: "wide",
        },
        {
          shotId: "c2",
          beatId: "b2",
          order: 1,
          heightPx: 600,
          gapAfterPx: 100,
          dialogueRatio: 0,
          shotSize: "wide",
        },
        {
          shotId: "c3",
          beatId: "b3",
          order: 2,
          heightPx: 600,
          gapAfterPx: 100,
          dialogueRatio: 0.5,
          shotSize: "close-up",
        },
      ]),
    ]);

    const model = buildScrollRhythmMinimap(report.episodes[0]!);
    expect(model.jumpItems.map((item) => [item.kind, item.rangeLabel, item.beatId])).toEqual([
      ["empty-run", "1–2컷", "b1"],
      ["dialogue-above-average", "3컷", "b3"],
    ]);
  });

  it("평균 초과 구간 안에 포함된 평균 미만 컷은 bandKind='dialogue'와 segmentMarker='dialogue-above-average'로 분리한다", () => {
    const episode = makePlannerEpisode("ep-mixed-segment", "혼합 구간 회차", [
      {
        shotId: "m1",
        beatId: "mb1",
        order: 0,
        heightPx: 600,
        gapAfterPx: 100,
        dialogueRatio: 0.6,
        shotSize: "close-up",
      },
      {
        shotId: "m2",
        beatId: "mb2",
        order: 1,
        heightPx: 600,
        gapAfterPx: 100,
        dialogueRatio: 0.05,
        shotSize: "medium",
      },
      {
        shotId: "m3",
        beatId: "mb3",
        order: 2,
        heightPx: 600,
        gapAfterPx: 100,
        dialogueRatio: 0,
        shotSize: "wide",
      },
      {
        shotId: "m4",
        beatId: "mb4",
        order: 3,
        heightPx: 600,
        gapAfterPx: 100,
        dialogueRatio: 0,
        shotSize: "wide",
      },
    ]);

    const report = deriveScrollRhythmReport([episode]);
    const model = buildScrollRhythmMinimap(report.episodes[0]!);

    expect(model.cuts[0]?.bandKind).toBe("above-average");
    expect(model.cuts[0]?.segmentMarker).toBe("dialogue-above-average");
    expect(model.cuts[1]?.bandKind).toBe("dialogue");
    expect(model.cuts[1]?.segmentMarker).toBe("dialogue-above-average");

    const { container } = render(
      <StudioScrollRhythmPanel
        episodes={[episode]}
        episodeId="ep-mixed-segment"
        onSelectShot={() => undefined}
      />,
    );

    const cut2Button = screen.getByRole("button", {
      name: /2컷으로 이동, 대사 컷, 대사 비율 5%/,
    });
    expect(cut2Button.getAttribute("data-band-kind")).toBe("dialogue");
    expect(cut2Button.getAttribute("data-segment-marker")).toBe("dialogue-above-average");
    expect(cut2Button.querySelector('[data-marker-dot="dialogue-above-average"]')).not.toBeNull();
    expect(cut2Button.getAttribute("aria-label")).not.toContain("대사 평균 초과");

    fireEvent.focus(cut2Button);
    const activeReadout = container.querySelector('[data-rhythm-readout="active"]');
    expect(activeReadout?.textContent).toContain("2컷 · 대사 컷 · 대사 5% (0.3배)");
    expect(activeReadout?.textContent).not.toContain("대사 평균 초과");
  });
});

describe("StudioScrollRhythmPanel", () => {
  it("빈 회차 목록과 비-플래너 회차를 군더더기 없는 1줄 안내로 렌더링한다", () => {
    const { rerender } = render(<StudioScrollRhythmPanel episodes={[]} episodeId="none" />);
    expect(screen.getByText("표시할 회차가 없어요.")).toBeTruthy();

    rerender(
      <StudioScrollRhythmPanel
        episodes={[
          {
            episodeId: "ep-meta",
            label: "1화",
            shots: [],
            pageMeta: { shotCount: 8, totalHeightPx: 9_600 },
          },
        ]}
        episodeId="ep-meta"
      />,
    );

    expect(screen.getByText("스크롤 리듬 · 1화")).toBeTruthy();
    expect(screen.getByText("플래너 컷 없음 · 페이지 기준 8컷 · 9,600px")).toBeTruthy();
    expect(screen.queryByText(/콘티 플래너 데이터가 없어서/)).toBeNull();
  });

  it("핵심 3칸 요약 지표와 인터랙티브 색띠·구간 마커 도트를 표시하고 클릭 시 해당 컷으로 이동한다", () => {
    const onSelectShot = vi.fn();
    const ep1 = makePlannerEpisode("ep-1", "1화", [
      {
        shotId: "p1",
        beatId: "prev-1",
        order: 0,
        heightPx: 700,
        gapAfterPx: 100,
        dialogueRatio: 0.2,
        shotSize: "medium",
      },
    ]);
    const ep2 = sampleEpisodeWithSegments();

    const { container } = render(
      <StudioScrollRhythmPanel
        episodes={[ep1, ep2]}
        episodeId="ep-2"
        onSelectShot={onSelectShot}
      />,
    );

    // 핵심 3칸 요약 지표 (tabular-nums, 1px 헤어라인)
    const metricsList = screen.getByLabelText("핵심 리듬 지표");
    expect(metricsList.tagName).toBe("DL");
    expect(metricsList.className).toContain("grid-cols-3");
    expect(metricsList.className).toContain("divide-x");
    expect(metricsList.className).toContain("border-y");
    expect(screen.getByText("컷 수")).toBeTruthy();
    expect(screen.getByText("대사 밀도")).toBeTruthy();
    expect(screen.getByText("평균 간격")).toBeTruthy();
    expect(screen.getByText("5컷")).toBeTruthy();
    expect(screen.getByText("20%")).toBeTruthy();
    expect(screen.getByText("140px")).toBeTruthy();

    // 직전 회차 자기 평균 대비 배율만 표시 (판정 문구 금지)
    expect(screen.getByText(/직전 1회차 평균 대비/)).toBeTruthy();

    // 색띠 막대 버튼: min-h-11, 명확한 aria-label, 키보드 포커스 링, 비색상 패턴/마커
    const cut1Button = screen.getByRole("button", {
      name: /1컷으로 이동, 대사 평균 초과, 대사 비율 45%, 높이 600px, 간격 100px/,
    });
    const cut3Button = screen.getByRole("button", {
      name: /3컷으로 이동, 무대사, 대사 비율 0%, 높이 900px, 간격 200px/,
    });
    expect(cut1Button.className).toContain("min-h-11");
    expect(cut1Button.className).toContain("focus-visible:ring-2");
    expect(cut1Button.className).toContain("motion-reduce:transition-none");
    expect(cut1Button.getAttribute("data-band-kind")).toBe("above-average");
    expect(cut1Button.querySelector('[data-marker-dot="dialogue-above-average"]')).not.toBeNull();
    expect(cut1Button.querySelector('[data-gap-band="true"]')).not.toBeNull();

    expect(cut3Button.className).toContain("border-dashed");
    expect(cut3Button.getAttribute("data-band-kind")).toBe("silent");
    expect(cut3Button.querySelector('[data-marker-dot="empty-run"]')).not.toBeNull();

    // 포커스 시 실시간 수치 안내 표시 후 블러 시 해제
    fireEvent.focus(cut1Button);
    const activeReadout = container.querySelector('[data-rhythm-readout="active"]');
    expect(activeReadout?.textContent).toContain("1컷");
    expect(activeReadout?.textContent).toContain("45%");
    expect(activeReadout?.textContent).toContain("600px");
    fireEvent.blur(cut1Button);
    expect(container.querySelector('[data-rhythm-readout="active"]')).toBeNull();

    // 막대 클릭 -> onSelectShot(episodeId, beatId)
    fireEvent.click(cut3Button);
    expect(onSelectShot).toHaveBeenCalledWith("ep-2", "beat-3");

    // 구간 빠른 이동 행 클릭 -> 해당 구간 첫 컷으로 즉시 이동
    const dialogueSegmentButton = screen.getByRole("button", {
      name: /1–2컷으로 이동, 대사 평균 초과/,
    });
    const emptyRunButton = screen.getByRole("button", {
      name: /3–4컷으로 이동, 대사 없는 컷 2개 연속/,
    });
    expect(dialogueSegmentButton.className).toContain("min-h-11");
    expect(emptyRunButton.className).toContain("min-h-11");

    fireEvent.click(dialogueSegmentButton);
    fireEvent.click(emptyRunButton);
    expect(onSelectShot).toHaveBeenNthCalledWith(2, "ep-2", "beat-1");
    expect(onSelectShot).toHaveBeenNthCalledWith(3, "ep-2", "beat-3");

    // 금지 규칙 점검: backdrop-blur 0건, 판정 문구 0건
    expect(container.innerHTML).not.toContain("backdrop-blur");
    for (const word of JUDGMENT_WORDS) {
      expect(container.textContent).not.toContain(word);
    }
  });

  it("특이 구간이 없으면 기존 상태 문구를 그대로 표시한다", () => {
    render(
      <StudioScrollRhythmPanel
        episodes={[
          makePlannerEpisode("ep-even", "균일 회차", [
            {
              shotId: "e1",
              beatId: "eb1",
              order: 0,
              heightPx: 700,
              gapAfterPx: 120,
              dialogueRatio: 0.25,
              shotSize: "medium",
            },
            {
              shotId: "e2",
              beatId: "eb2",
              order: 1,
              heightPx: 700,
              gapAfterPx: 120,
              dialogueRatio: 0.25,
              shotSize: "medium",
            },
          ]),
        ]}
        episodeId="ep-even"
      />,
    );

    expect(
      screen.getByText(
        "회차 평균보다 대사 비율이 두드러진 구간이나, 대사 없는 컷의 연속 구간이 없어요.",
      ),
    ).toBeTruthy();
  });
});

describe("StudioScrollRhythmSfxStrip", () => {
  it("효과음이 없으면 1줄 빈 상태 안내를 표시한다", () => {
    const emptyAnalysis = analyzeStudioScrollRhythm([
      { id: "p1", canvasH: 1_280, elements: [{ type: "frame", y: 0, height: 600 }] },
    ]);

    render(<StudioScrollRhythmSfxStrip analysis={emptyAnalysis} />);
    expect(screen.getByText("이 회차에는 효과음이 없어요.")).toBeTruthy();
  });

  it("효과음 요약 3칸·색띠 미니맵·기준 초과 페이지 클릭 이동을 제공한다", () => {
    const onSelectPage = vi.fn();
    const analysis = analyzeStudioScrollRhythm([
      {
        id: "page-dense",
        canvasH: 1_280,
        elements: [0, 180, 420, 740, 1_060].map((y, index) => ({
          type: "sfx",
          y,
          height: 80,
          text: `쾅 ${index}`,
          sfxCategory: "impact",
        })),
      },
      {
        id: "page-silent",
        canvasH: 1_280,
        elements: [{ type: "frame", y: 0, height: 600 }],
      },
      {
        id: "page-light",
        canvasH: 1_280,
        elements: [{ type: "sfx", y: 200, height: 80, text: "휙", sfxCategory: "motion" }],
      },
    ]);

    const sfxModel = buildScrollRhythmSfxMinimap(analysis);
    expect(sfxModel.pages.map((page) => page.bandKind)).toEqual(["dense", "silent", "present"]);
    expect(sfxModel.densePages.map((page) => page.pageId)).toEqual(["page-dense"]);

    const { container } = render(
      <StudioScrollRhythmSfxStrip analysis={analysis} onSelectPage={onSelectPage} />,
    );

    expect(screen.getByText("6개")).toBeTruthy();
    expect(screen.getByText("1곳")).toBeTruthy();
    expect(screen.getByText("impact")).toBeTruthy();
    expect(screen.getByText("motion")).toBeTruthy();

    const denseBar = screen.getByRole("button", {
      name: /page-dense로 이동, 화면당 4개 초과, 효과음 5개/,
    });
    const silentBar = screen.getByRole("button", {
      name: /page-silent로 이동, 효과음 없음, 효과음 0개/,
    });
    expect(denseBar.className).toContain("min-h-11");
    expect(denseBar.className).toContain("focus-visible:ring-2");
    expect(denseBar.className).toContain("motion-reduce:transition-none");
    expect(denseBar.querySelector('[data-sfx-marker-dot="dense"]')).not.toBeNull();
    expect(silentBar.className).toContain("border-dashed");

    fireEvent.focus(denseBar);
    expect(container.querySelector('[data-sfx-readout="active"]')?.textContent).toContain(
      "page-dense",
    );

    fireEvent.click(silentBar);
    expect(onSelectPage).toHaveBeenCalledWith("page-silent");

    const denseJumpRow = screen.getByRole("button", {
      name: "page-dense로 이동, 효과음 5개, 화면당 5개",
    });
    expect(denseJumpRow.className).toContain("min-h-11");
    fireEvent.click(denseJumpRow);
    expect(onSelectPage).toHaveBeenCalledWith("page-dense");

    expect(container.innerHTML).not.toContain("backdrop-blur");
    for (const word of JUDGMENT_WORDS) {
      expect(container.textContent).not.toContain(word);
    }
  });
});
