// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  TensionCutDetail,
  TensionMethodNotes,
  TensionSegmentList,
  TensionTable,
} from "./WebtoonTensionReadout";
import {
  TENSION_MAP_CONFIG,
  TENSION_MAP_PARAMETERS,
  type TensionCut,
  type TensionMapResult,
} from "./webtoon-tension-map";
import { TENSION_MAP_SAMPLE_SCRIPT, buildTensionMapView } from "./webtoon-tension-map-source";

function sampleResult(): TensionMapResult {
  const view = buildTensionMapView({ kind: "script", script: TENSION_MAP_SAMPLE_SCRIPT, panels: [] });
  if (view.status !== "ready") throw new Error("sample script must produce a curve");
  return view.result;
}

beforeEach(() => {
  useI18n.getState().setLang("ko");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("WebtoonTensionReadout", () => {
  it("renders TensionCutDetail basis weights and covering segments for a peak cut", () => {
    const result = sampleResult();
    const peakCut = result.cuts[4]!;

    render(
      <TensionCutDetail
        cut={peakCut}
        cuts={result.cuts}
        segments={result.segments}
      />,
    );

    const detail = screen.getByTestId("tension-cut-detail");
    expect(detail.getAttribute("aria-label")).toBe("컷 5 긴장도 근거");
    expect(within(detail).getByText("0.87")).toBeTruthy();
    expect(within(detail).getByText("절정 후보")).toBeTruthy();
    expect(within(detail).getByText("급함 후보")).toBeTruthy();
    expect(
      within(detail).queryByText(
        "알 수 없는 근거는 0이나 중립값으로 채우지 않고 합에서 빼요. 남은 근거의 비중을 다시 맞춰 계산해요.",
      ),
    ).toBeNull();
  });

  it("explains omitted bases when a cut has null emotion, shot scale, and dwell time", () => {
    const partialCut: TensionCut = {
      id: "cut-partial",
      index: 1,
      summary: "",
      emotion: null,
      shotScale: null,
      cameraAngle: null,
      dwellSec: null,
      heightPx: null,
      gutterBeforePx: null,
      dialogueCount: 0,
      basis: [],
      components: { emotion: null, shot: null, tempo: null },
      tension: 0.5,
      flags: [],
    };

    render(<TensionCutDetail cut={partialCut} cuts={[partialCut]} segments={[]} />);

    const detail = screen.getByTestId("tension-cut-detail");
    expect(within(detail).getAllByText("알 수 없음: 계산에서 뺐어요")).toHaveLength(3);
    expect(
      within(detail).getByText(
        "알 수 없는 근거는 0이나 중립값으로 채우지 않고 합에서 빼요. 남은 근거의 비중을 다시 맞춰 계산해요.",
      ),
    ).toBeTruthy();
    expect(detail.querySelector("ul")).toBeNull();
  });

  it("renders empty and populated TensionSegmentList and triggers onSelect with startIndex", () => {
    const result = sampleResult();
    const onSelect = vi.fn();

    const { rerender } = render(
      <TensionSegmentList cuts={result.cuts} segments={[]} onSelect={onSelect} />,
    );
    const list = screen.getByTestId("tension-segment-list");
    expect(within(list).getByText("기준에 걸린 후보 구간이 없어요.")).toBeTruthy();
    expect(within(list).queryAllByRole("button")).toHaveLength(0);

    rerender(
      <TensionSegmentList cuts={result.cuts} segments={result.segments} onSelect={onSelect} />,
    );
    const buttons = within(list).getAllByRole("button");
    expect(buttons).toHaveLength(result.segments.length);

    fireEvent.click(buttons[0]!);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(result.segments[0]!.startIndex);
  });

  it("renders TensionTable inside a disclosure with selection highlight and sr-only unknown markers", () => {
    const cuts: readonly TensionCut[] = [
      {
        id: "cut-0",
        index: 0,
        summary: "주인공 등장",
        emotion: "calm",
        shotScale: "medium-shot",
        cameraAngle: "eye-level",
        dwellSec: 2.5,
        heightPx: 600,
        gutterBeforePx: 120,
        dialogueCount: 1,
        basis: ["emotion", "shot", "dwell"],
        components: { emotion: 0.15, shot: 0.45, tempo: 0.4 },
        tension: 0.35,
        flags: ["drag"],
      },
      {
        id: "cut-1",
        index: 1,
        summary: "",
        emotion: null,
        shotScale: null,
        cameraAngle: null,
        dwellSec: null,
        heightPx: null,
        gutterBeforePx: null,
        dialogueCount: 0,
        basis: [],
        components: { emotion: null, shot: null, tempo: null },
        tension: 0.5,
        flags: [],
      },
    ];

    render(<TensionTable cuts={cuts} selectedIndex={1} />);

    const details = screen.getByTestId("tension-table-details");
    expect(details.tagName).toBe("DETAILS");
    expect(within(details).getByText("표로 보기 (곡선의 텍스트 대안)")).toBeTruthy();

    const region = details.querySelector('[role="region"]');
    expect(region?.getAttribute("tabindex")).toBe("0");

    const rows = details.querySelectorAll("tbody tr");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.getAttribute("data-selected")).toBeNull();
    expect(rows[1]?.getAttribute("data-selected")).toBe("true");
    // Second row has missing summary, emotion, shotScale, dwellSec, and flags -> 5 "모름" markers.
    expect(within(rows[1] as HTMLElement).getAllByText("모름")).toHaveLength(5);
  });

  it("renders TensionMethodNotes formulas from config and all parameter table rows", () => {
    render(<TensionMethodNotes />);

    const notes = screen.getByTestId("tension-method-notes");
    expect(notes.tagName).toBe("DETAILS");
    expect(within(notes).getByText("계산 방법과 한계 (모두 휴리스틱)")).toBeTruthy();
    expect(notes.textContent).toContain(`${TENSION_MAP_CONFIG.dwell.speedPxPerSec}px/s`);
    expect(notes.textContent).toContain(`${TENSION_MAP_CONFIG.dwell.dialogueSec}초`);
    expect(notes.textContent).toContain(
      `감정 × ${TENSION_MAP_CONFIG.weights.emotion} + 샷 × ${TENSION_MAP_CONFIG.weights.shot} + 템포 × ${TENSION_MAP_CONFIG.weights.tempo}`,
    );

    const parameterRows = notes.querySelectorAll("tbody tr");
    expect(parameterRows).toHaveLength(TENSION_MAP_PARAMETERS.length);
  });
});
