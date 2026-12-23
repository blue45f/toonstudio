// @vitest-environment jsdom

/** 필압을 맞추러 온 작가에게 엔진 시험판을 펼쳐 보이거나, 열지도 않은 시험판을 돌리지 않는지 지킨다. */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioPressureCurveGraph } from "../workspace/StudioPressureCurveGraph";

const started = vi.hoisted(() => vi.fn());
vi.mock("../drawing/offscreen-input-pipeline/StudioInputPipelineSection", () => ({
  default: () => { started(); return <p>엔진 시험판</p>; },
}));

afterEach(() => {
  cleanup();
  started.mockClear();
  useI18n.setState({ lang: "ko" });
});

const open = (summary: HTMLElement) => {
  const details = summary.closest("details")!;
  details.open = !details.open;
  fireEvent(details, new Event("toggle"));
};

describe("필압 설정의 엔진 시험판", () => {
  it("접어 두고, 열었을 때만 돌리고, 닫으면 멈춘다", async () => {
    render(<StudioPressureCurveGraph pressureCurve={1} onPressureCurveChange={vi.fn()} />);
    const summary = screen.getByText("개발자용 시험 캔버스");
    expect(summary.closest("details")!.open).toBe(false);
    expect(started).not.toHaveBeenCalled();
    open(summary);
    expect(await screen.findByText("엔진 시험판")).toBeTruthy();
    expect(screen.getByText(/원고에는 남지 않아요/u)).toBeTruthy();
    open(summary);
    expect(screen.queryByText("엔진 시험판")).toBeNull();
  });

  it("영어 화면에는 영어로 알린다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioPressureCurveGraph pressureCurve={1} onPressureCurveChange={vi.fn()} />);
    expect(screen.getByText("Developer test canvas").closest("details")!.textContent).not.toMatch(/\p{Script=Hangul}/u);
  });
});
