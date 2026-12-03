// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_SHADING_SHAPE_DEFAULTS } from "./studio-shading-depth-geometry";
import { StudioShadingDepthControls } from "./StudioShadingDepthControls";

import type { StudioShadingDepthState } from "./useStudioShadingDepth";

import { useI18n } from "@/shared/lib/i18n";

function depthState(overrides: Partial<StudioShadingDepthState> = {}): StudioShadingDepthState {
  return {
    deviceClass: "standard",
    phase: "idle",
    fraction: null,
    seconds: null,
    failure: null,
    noAi: false,
    depthReady: false,
    stale: false,
    geometry: null,
    start: vi.fn(),
    confirm: vi.fn(),
    cancel: vi.fn(),
    showWithoutAi: vi.fn(),
    ...overrides,
  };
}

function renderControls(depth: StudioShadingDepthState, mode: "flat" | "silhouette" | "ai" = "ai") {
  const onModeChange = vi.fn();
  const onShapeChange = vi.fn();
  render(<StudioShadingDepthControls mode={mode} onModeChange={onModeChange} depth={depth} shape={STUDIO_SHADING_SHAPE_DEFAULTS} onShapeChange={onShapeChange} />);
  return { onModeChange, onShapeChange };
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("자동 명암 형태 읽기 컨트롤", () => {
  it("형태 읽기 3단 선택은 aria-pressed이고 고르면 알린다. 평면·실루엣에서는 AI 카드를 그리지 않는다", () => {
    const { onModeChange } = renderControls(depthState(), "silhouette");
    const group = screen.getByRole("group", { name: "형태 읽기" });
    expect(group).toBeTruthy();
    expect(screen.getByRole("button", { name: "실루엣" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "AI 입체" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "AI 입체" }));
    expect(onModeChange).toHaveBeenCalledWith("ai");
    expect(screen.queryByText(/기기 안 AI가/u)).toBeNull();
    for (const name of ["평면", "실루엣", "AI 입체"]) expect(screen.getByRole("button", { name }).className).toContain("min-h-11");
  });

  it("AI 카드는 전송 없음·모델 크기·한계 문구와 [형태 읽기]·AI 없이 보기 단추를 보인다", () => {
    const depth = depthState();
    renderControls(depth);
    expect(screen.getByText(/그림은 기기를 떠나지 않아요/u).textContent).toContain("처음 한 번 모델 약 19.1MB를 내려받아요.");
    expect(screen.getByText(/눈·머리카락 같은 세부는 틀릴 수 있어요/u)).toBeTruthy();
    // REA 10: 근거가 약했던 "합친 사본" 안내 대신 실제 기능인 "선화 참조"를 가리킨다.
    expect(screen.getByText(/아래 '선화 참조'에서 골라 주세요\. 합칠 필요는 없어요\. 펜으로 그린 벡터 선은 아직 쓸 수 없어요\./u)).toBeTruthy();
    expect(screen.queryByText(/합친 사본/u)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "형태 읽기" }));
    expect(depth.start).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "AI 없이 실루엣 입체로 보기" }));
    expect(depth.showWithoutAi).toHaveBeenCalledTimes(1);
    const roundness = screen.getByRole("slider", { name: "둥글기" });
    expect(roundness.getAttribute("aria-valuetext")).toBe("둥글기 35%");
  });

  it("진행은 role=status와 [취소], 오류는 role=alert와 [다시 읽기]다", () => {
    const downloading = depthState({ phase: "download", fraction: 0.63 });
    renderControls(downloading);
    expect(screen.getByRole("status").textContent).toBe("모델을 내려받는 중… 63%");
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(downloading.cancel).toHaveBeenCalledTimes(1);
    cleanup();

    renderControls(depthState({ phase: "failed", failure: { code: "modelLoad", status: 503 } }));
    expect(screen.getByRole("alert").textContent).toBe("모델을 받지 못했어요(HTTP 503). 잠시 뒤 다시 눌러 주세요.");
    expect(screen.getByRole("button", { name: "다시 읽기" })).toBeTruthy();
    cleanup();

    renderControls(depthState({ phase: "failed", failure: { code: "memory" } }));
    expect(screen.getByRole("alert").textContent).toContain("기기 메모리가 부족해");
  });

  it("메모리가 적은 기기의 확인, 다 읽은 결과, 그림이 바뀐 뒤 안내를 보인다", () => {
    const confirming = depthState({ phase: "confirm" });
    renderControls(confirming);
    fireEvent.click(screen.getByRole("button", { name: "계속" }));
    expect(confirming.confirm).toHaveBeenCalledTimes(1);
    cleanup();

    renderControls(depthState({ phase: "ready", seconds: 7.8, depthReady: true }));
    expect(screen.getByRole("status").textContent).toBe("형태를 읽었어요(7.8초). 광원을 움직이면 바로 바뀌어요.");
    cleanup();

    renderControls(depthState({ stale: true }));
    expect(screen.getByRole("status").textContent).toBe("형태를 읽은 뒤 그림이 바뀌었어요. 다시 읽어 주세요.");
  });

  it("영어 화면에서도 같은 컨트롤이 영어로 보인다", () => {
    useI18n.setState({ lang: "en" });
    renderControls(depthState());
    expect(screen.getByRole("group", { name: "Read the form" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "AI depth" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Use a silhouette form without AI" })).toBeTruthy();
    expect(screen.getByText(/The image never leaves this device/u)).toBeTruthy();
  });
});
