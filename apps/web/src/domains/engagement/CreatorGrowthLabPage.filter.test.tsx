// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import { buildGrowthExperimentsCsv } from "./creator-growth-csv";
import { CreatorGrowthLabPage } from "./CreatorGrowthLabPage";
import { useEngagement } from "./engagement-store";
import type { GrowthExperiment } from "./engagement-model";

function makeExperiment(
  id: string,
  name: string,
  status: GrowthExperiment["status"],
  projectId = "proj-1",
): GrowthExperiment {
  return {
    id,
    projectId,
    name,
    hypothesis: `${name} 가설 설명`,
    primaryMetric: "open-rate",
    minimumSample: 100,
    status,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    variants: [
      {
        id: `${id}-a`,
        label: "A안",
        note: "",
        metrics: { impressions: 120, opens: 45, starts: 30, completes: 20, subscribes: 8 },
      },
      {
        id: `${id}-b`,
        label: "B안",
        note: "",
        metrics: { impressions: 120, opens: 62, starts: 40, completes: 29, subscribes: 14 },
      },
    ],
  };
}

function RouteProbe() {
  const location = useLocation();
  return <output data-testid="growth-route">{`${location.pathname}${location.search}`}</output>;
}

beforeEach(() => {
  window.localStorage.clear();
  setStudioUiExperienceLevel("simple");
  useI18n.getState().setLang("ko");
  useEngagement.setState({
    growthExperiments: [
      makeExperiment("exp-run", "1화 썸네일 구도 실험", "running", "proj-1"),
      makeExperiment("exp-done", "프롤로그 제목 실험", "completed", "proj-1"),
    ],
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  setStudioUiExperienceLevel("simple");
  useI18n.getState().setLang("ko");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("CreatorGrowthLabPage 상태·검색 URL 필터 및 실험 CSV", () => {
  it("buildGrowthExperimentsCsv가 UTF-8 BOM과 수식 인젝션 방어를 적용한다", () => {
    const csv = buildGrowthExperimentsCsv([
      makeExperiment("exp-1", "=SUM(1,2)", "running", "@proj"),
    ]);

    expect(csv.startsWith("\uFEFFexperimentId,projectId,experimentName,status")).toBe(true);
    expect(csv).toContain(`exp-1,'@proj,"'=SUM(1,2)",running,open-rate`);
  });

  it("projectId를 유지하면서 상태·검색 URL 필터를 동기화하고 빈 필터 결과를 복구한다", () => {
    render(
      <MemoryRouter initialEntries={["/creator/growth?projectId=proj-1"]}>
        <CreatorGrowthLabPage />
        <RouteProbe />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "1화 썸네일 구도 실험" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "프롤로그 제목 실험" })).toBeTruthy();

    fireEvent.click(screen.getByTestId("growth-status-filter-running"));
    expect(screen.getByTestId("growth-route").textContent).toBe("/creator/growth?projectId=proj-1&status=running");
    expect(screen.getByRole("heading", { name: "1화 썸네일 구도 실험" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "프롤로그 제목 실험" })).toBeNull();

    const searchInput = screen.getByTestId("growth-experiment-search");
    fireEvent.change(searchInput, { target: { value: "없는실험명" } });
    expect(screen.getByText("맞는 실험이 없어요")).toBeTruthy();

    fireEvent.click(screen.getByTestId("growth-filter-reset"));
    expect(screen.getByTestId("growth-route").textContent).toBe("/creator/growth?projectId=proj-1");
    expect(screen.getByRole("heading", { name: "프롤로그 제목 실험" })).toBeTruthy();
  });

  it("실험 리포트 CSV 버튼이 UTF-8 CSV 다운로드를 실행한다", () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:growth-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/creator/growth?projectId=proj-1"]}>
        <CreatorGrowthLabPage />
      </MemoryRouter>,
    );

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "CSV 받기" }));

    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it("새 실험은 단추를 눌러야 열리고, 이름만 적어도 기본값으로 만들어진다", () => {
    render(
      <MemoryRouter initialEntries={["/creator/growth?projectId=proj-2"]}>
        <CreatorGrowthLabPage />
      </MemoryRouter>,
    );

    expect(screen.queryByRole("textbox", { name: "실험 이름" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "새 실험" }));
    fireEvent.click(screen.getByRole("button", { name: "만들기" }));
    expect(screen.getByTestId("growth-form-error").textContent).toContain("이름");

    fireEvent.change(screen.getByRole("textbox", { name: "실험 이름" }), { target: { value: "2화 표지" } });
    fireEvent.click(screen.getByRole("button", { name: "만들기" }));

    const created = useEngagement.getState().growthExperiments.find((item) => item.name === "2화 표지");
    expect(created).toMatchObject({ projectId: "proj-2", minimumSample: 100, primaryMetric: "open-rate" });
    expect(screen.getByRole("heading", { name: "2화 표지" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "실험 이름" })).toBeNull();
  });
});

describe("CreatorGrowthLabPage 표시 밀도 연동 · 텔레메트리 접이식 공시 · 미디어 토글 단순화", () => {
  it("간편↔전문가 전환 시 리마운트 없이 텔레메트리 공시를 동기화하고 PAGE_EXTRAS_PANEL 포털 비이탈과 히어로 하향 배치를 유지한다", () => {
    render(
      <MemoryRouter initialEntries={["/creator/growth?projectId=proj-1"]}>
        <CreatorGrowthLabPage />
      </MemoryRouter>,
    );

    const root = screen.getByTestId("creator-growth-lab-root");
    const disclosure = screen.getByTestId("creator-growth-telemetry-disclosure") as HTMLDetailsElement;
    const summary = disclosure.querySelector("summary");
    const chevron = disclosure.querySelector("summary svg");
    const hud = screen.getByTestId("creator-growth-telemetry-hud");
    const experimentHeading = screen.getByRole("heading", { name: "1화 썸네일 구도 실험" });
    const anchors = root.querySelectorAll("[data-page-extra-anchor]");
    const heroAnchor = anchors[anchors.length - 1];

    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
    expect(disclosure.className).toContain("group/growth-hud");
    expect(summary?.className).toContain("min-h-11");
    expect(chevron?.getAttribute("class")).toContain("group-open/growth-hud:rotate-180");
    expect(chevron?.getAttribute("class")).toContain("motion-reduce:transition-none");
    expect(disclosure.contains(hud)).toBe(true);
    expect(disclosure.querySelector("[data-page-extras-panel]")?.contains(hud)).toBe(true);
    expect(root.querySelectorAll("details details")).toHaveLength(0);
    expect(heroAnchor).toBeTruthy();
    expect(
      experimentHeading.compareDocumentPosition(heroAnchor!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    act(() => {
      setStudioUiExperienceLevel("expert");
    });
    expect(root.getAttribute("data-ui-experience")).toBe("expert");
    expect(screen.getByTestId("creator-growth-telemetry-disclosure")).toBe(disclosure);
    expect(disclosure.open).toBe(true);

    act(() => {
      useI18n.getState().setLang("en");
    });
    expect(summary?.textContent).not.toMatch(/[가-힣]/u);
    expect(hud.textContent).not.toMatch(/[가-힣]/u);

    act(() => {
      setStudioUiExperienceLevel("simple");
    });
    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(screen.getByTestId("creator-growth-telemetry-disclosure")).toBe(disclosure);
    expect(disclosure.open).toBe(false);
  });

  it("동영상·오디오 미디어 토글 활성 시 채움 단추 대신 완화 칩 스타일을 사용한다", () => {
    render(
      <MemoryRouter initialEntries={["/creator/growth?projectId=proj-1"]}>
        <CreatorGrowthLabPage />
      </MemoryRouter>,
    );

    const videoToggle = screen.getByTestId("creator-growth-video-toggle");
    const audioToggle = screen.getByTestId("creator-growth-audio-toggle");

    fireEvent.click(videoToggle);
    expect(videoToggle.getAttribute("aria-pressed")).toBe("true");
    expect(videoToggle.className).toContain("border-accent/60");
    expect(videoToggle.className).toContain("bg-accent-soft");
    expect(videoToggle.className).toContain("text-accent");
    expect(videoToggle.className).not.toContain("text-on-accent");
    expect(videoToggle.className).toContain("min-h-11");

    fireEvent.click(audioToggle);
    expect(audioToggle.getAttribute("aria-pressed")).toBe("true");
    expect(audioToggle.className).toContain("border-accent/60");
    expect(audioToggle.className).toContain("bg-accent-soft");
    expect(audioToggle.className).toContain("text-accent");
    expect(audioToggle.className).not.toContain("text-on-accent");
    expect(audioToggle.className).toContain("min-h-11");
  });

  it("텔레메트리 공시가 닫혀 있으면 음성 재생을 차단하고, 열림 후 닫기·간편 전환 시 speechSynthesis.cancel()로 즉시 중지한다", () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        text: string;
        lang = "";
        rate = 1;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      },
    );

    render(
      <MemoryRouter initialEntries={["/creator/growth?projectId=proj-1"]}>
        <CreatorGrowthLabPage />
      </MemoryRouter>,
    );

    const disclosure = screen.getByTestId("creator-growth-telemetry-disclosure") as HTMLDetailsElement;
    const btn = screen.getByTestId("creator-growth-telemetry-audio-btn");

    // 0) 닫힌 상태(active=false)에서는 클릭해도 음성 브리핑을 시작하지 않는다.
    fireEvent.click(btn);
    expect(speak).not.toHaveBeenCalled();
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    // 1) 직접 공시를 열어 브리핑 실행 후 닫는 경로
    disclosure.open = true;
    fireEvent(disclosure, new Event("toggle"));
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(speak).toHaveBeenCalledTimes(1);
    cancel.mockClear();

    disclosure.open = false;
    fireEvent(disclosure, new Event("toggle"));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.textContent).toContain("음성 브리핑");

    // 2) 전문가 밀도에서 실행 후 간편 밀도로 전환하는 경로
    act(() => {
      setStudioUiExperienceLevel("expert");
    });
    expect(disclosure.open).toBe(true);
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    cancel.mockClear();

    act(() => {
      setStudioUiExperienceLevel("simple");
    });
    expect(disclosure.open).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.textContent).toContain("음성 브리핑");
  });
});
