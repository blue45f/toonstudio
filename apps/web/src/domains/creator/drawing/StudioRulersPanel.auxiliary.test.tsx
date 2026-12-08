// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import { StudioRulersPanel, type StudioPerspectiveGuideState } from "./StudioRulersPanel";
import { buildPerspectiveGridSegments, type PerspectiveGuide } from "./studio-perspective-guide";
import { createPerspectivePenSnapSession, snapPerspectivePenPoint } from "./studio-perspective-pen-snap";

afterEach(cleanup);
const canvas = { width: 500, height: 500 };
const guide: PerspectiveGuide = {
  kind: "two-point", horizonAngle: 0,
  left: { x: 100, y: 250 }, right: { x: 400, y: 250 },
};

describe("보조 원근 가이드 패널", () => {
  it("보이는 원호·저장 가이드·실제 펜이 같은 좌표를 사용한다", () => {
    const previous = useI18n.getState().lang;
    useI18n.setState({ lang: "ko" });
    try {
      const change = vi.fn();
      render(<StudioRulersPanel onRulersChange={vi.fn()} onSymmetryChange={vi.fn()} onPerspectiveGuideChange={change}
        initialPerspectiveGuide={guide} initialPerspectiveGuideEnabled perspectiveCanvasSize={canvas} />);
      fireEvent.click(screen.getByText("동심원"));
      const state = change.mock.calls.at(-1)![0] as StudioPerspectiveGuideState;
      expect(state.canvas).toEqual(canvas);
      const auxiliary = state.segments.filter((line) => line.family === "auxiliary");
      expect(auxiliary).toEqual(buildPerspectiveGridSegments({ guide: state.guide, canvas }).filter((line) => line.family === "auxiliary"));
      const point = { x: 340, y: 250 };
      const snapped = snapPerspectivePenPoint(createPerspectivePenSnapSession(state, point), point);
      expect(snapped.point).toEqual({ x: 370, y: 250 });
    } finally { useI18n.setState({ lang: previous }); }
  });

  it("다시 연 패널에서 없음 선택은 저장된 동심원과 스냅을 모두 끈다", () => {
    const previous = useI18n.getState().lang;
    useI18n.setState({ lang: "ko" });
    try {
      const change = vi.fn();
      render(<StudioRulersPanel onRulersChange={vi.fn()} onSymmetryChange={vi.fn()} onPerspectiveGuideChange={change}
        initialPerspectiveGuide={{ ...guide, auxiliaryKind: "concentric" }} initialPerspectiveGuideEnabled
        initialPerspectiveAuxiliaryKind="concentric" perspectiveCanvasSize={canvas} />);
      fireEvent.click(screen.getByText("없음"));
      const state = change.mock.calls.at(-1)![0] as StudioPerspectiveGuideState;
      expect(state.guide.auxiliaryKind).toBe("none");
      expect(state.segments.filter((line) => line.family === "auxiliary")).toEqual([]);
      expect(createPerspectivePenSnapSession(state, { x: 340, y: 250 })?.arcCenter).toBeUndefined();
    } finally { useI18n.setState({ lang: previous }); }
  });
});
