// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  StudioEpisodeStageComparePanel,
  type EpisodeCompareEpisodeOption,
} from "./StudioEpisodeStageComparePanel";

const SAMPLE_EPISODES: readonly EpisodeCompareEpisodeOption[] = [
  { id: "ep-1", episodeNumber: 1, title: "1화 · 첫 만남" },
  { id: "ep-2", episodeNumber: 2, title: "2화 · 대립" },
  { id: "ep-3", episodeNumber: 3, title: "3화 · 반전", isLatest: true },
];

function renderPanel(props?: Partial<React.ComponentProps<typeof StudioEpisodeStageComparePanel>>) {
  return render(
    <MemoryRouter>
      <StudioEpisodeStageComparePanel
        projectId="proj-alpha"
        episodes={SAMPLE_EPISODES}
        {...props}
      />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("StudioEpisodeStageComparePanel", () => {
  it("회차를 전환하고 선택한 회차에 맞는 /studio/canvas?episode= 딥링크를 갱신한다", () => {
    const onSelectedEpisodeChange = vi.fn();
    renderPanel({ onSelectedEpisodeChange });

    const deepLink = screen.getByRole("link", { name: /3화 캔버스 열기/u });
    expect(deepLink.getAttribute("href")).toBe("/studio/canvas?episode=ep-3&project=proj-alpha");
    expect(deepLink.getAttribute("href")).toContain("/studio/canvas?episode=ep-3");

    const select = screen.getByLabelText("비교할 회차 선택") as HTMLSelectElement;
    expect(select.value).toBe("ep-3");

    fireEvent.change(select, { target: { value: "ep-1" } });
    expect(onSelectedEpisodeChange).toHaveBeenCalledWith("ep-1");

    const updatedDeepLink = screen.getByRole("link", { name: /1화 캔버스 열기/u });
    expect(updatedDeepLink.getAttribute("href")).toContain("/studio/canvas?episode=ep-1");
  });

  it("2열·3열 나란히 비교 토글과 콘티·선화·채색·식자·다국어 5단계 전환이 동작한다", () => {
    const view = renderPanel();

    const grid = () => view.container.querySelector("[data-compare-stage-grid]");
    expect(grid()?.getAttribute("data-compare-stage-grid")).toBe("2");
    expect(view.container.querySelectorAll("[data-compare-stage-pane]")).toHaveLength(2);
    expect(view.container.querySelector('[data-compare-stage-pane="conti"]')).toBeTruthy();
    expect(view.container.querySelector('[data-compare-stage-pane="lineart"]')).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "3열 비교" }));
    expect(grid()?.getAttribute("data-compare-stage-grid")).toBe("3");
    expect(view.container.querySelectorAll("[data-compare-stage-pane]")).toHaveLength(3);
    expect(view.container.querySelector('[data-compare-stage-pane="coloring"]')).toBeTruthy();

    const stagesGroup = screen.getByRole("group", { name: "비교할 공정 단계 선택" });
    fireEvent.click(within(stagesGroup).getByRole("button", { name: "다국어" }));
    expect(view.container.querySelector('[data-compare-stage-pane="localization"]')).toBeTruthy();

    fireEvent.click(within(stagesGroup).getByRole("button", { name: "식자" }));
    expect(view.container.querySelector('[data-compare-stage-pane="lettering"]')).toBeTruthy();
  });

  it("스테이지 클릭으로 좌표 고정 핀을 배치하고 미해결만/전체 필터와 해결 토글을 처리한다", () => {
    const view = renderPanel({ selectedEpisodeId: "ep-1" });
    const stageSurface = view.container.querySelector('[data-stage-pin-surface="conti"]') as HTMLButtonElement;
    expect(stageSurface).toBeTruthy();

    vi.spyOn(stageSurface, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      right: 200,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent.click(stageSurface, { clientX: 150, clientY: 25 });
    const draftForm = view.container.querySelector('[data-draft-pin-form="true"]');
    expect(draftForm).toBeTruthy();
    expect(draftForm?.textContent).toContain("X 75%");
    expect(draftForm?.textContent).toContain("Y 25%");

    fireEvent.change(screen.getByLabelText("작성자"), { target: { value: "PD 하은" } });
    fireEvent.change(screen.getByLabelText("핀 코멘트"), { target: { value: "컷 간격이 좁아요" } });
    fireEvent.click(screen.getByRole("button", { name: "핀 등록" }));

    expect(screen.getByText("PD 하은")).toBeTruthy();
    expect(screen.getByText("75% · 25%")).toBeTruthy();
    expect(screen.getByText("컷 간격이 좁아요")).toBeTruthy();

    // 초기 시드에 resolved 핀 1건 + open 핀 1건 + 신규 open 핀 1건 = 전체 3건 / 미해결 2건
    fireEvent.click(screen.getByRole("button", { name: /미해결만/u }));
    expect(screen.queryByText("선화 팀장")).toBeNull();
    expect(screen.getByText("PD 하은")).toBeTruthy();

    const createdItem = screen.getByText("컷 간격이 좁아요").closest("article") as HTMLElement;
    fireEvent.click(within(createdItem).getByRole("button", { name: "해결 완료" }));
    // 미해결만 필터가 켜져 있으므로 해결 처리 즉시 목록에서 숨겨진다.
    expect(screen.queryByText("컷 간격이 좁아요")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /전체/u }));
    expect(screen.getByText("컷 간격이 좁아요")).toBeTruthy();
  });

  it("무좌석 게스트 검수 링크 빌더가 유료 팀 좌석과 분리된 읽기/핀코멘트 전용 링크를 복사한다", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    renderPanel();
    const builder = screen.getByRole("region", { name: "무좌석 게스트 검수 링크 빌더" });
    expect(within(builder).getByText(/팀 좌석 0석 사용/u)).toBeTruthy();
    expect(within(builder).getByText(/유료 팀 좌석과 분리 \(0석 차감\)/u)).toBeTruthy();

    const urlInput = within(builder).getByLabelText("무좌석 게스트 검수 URL") as HTMLInputElement;
    expect(urlInput.value).toContain("/production/review/proj-alpha/guest-ep-3");
    expect(urlInput.value).toContain("mode=pin-comment");
    expect(urlInput.value).toContain("seat=guest-zero");

    fireEvent.click(within(builder).getByRole("button", { name: /읽기 전용 · 무좌석/u }));
    expect(urlInput.value).toContain("mode=view");
    expect(within(builder).getByText("배지: 읽기 전용 게스트")).toBeTruthy();

    fireEvent.click(within(builder).getByRole("button", { name: "게스트 링크 복사" }));
    expect(writeText).toHaveBeenCalledWith(urlInput.value);
    expect(await within(builder).findByText("게스트 링크 복사됨")).toBeTruthy();
  });

  it("영어 로케일에서는 모든 라벨이 영어로 분리 렌더링되고 44px 터치 영역을 준수한다", () => {
    useI18n.setState({ lang: "en" });
    const view = renderPanel();

    expect(screen.getByRole("button", { name: "2 columns" }).className).toContain("min-h-11");
    expect(screen.getByRole("button", { name: "3 columns" }).className).toContain("min-h-11");
    expect(screen.getByText(/0 paid team seats/u)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Open Ep\.3 canvas/u })).toBeTruthy();
    expect(view.container.querySelector('[data-episode-stage-compare-panel="true"]')).toBeTruthy();
  });
});
