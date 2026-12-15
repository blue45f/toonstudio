// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { peekPendingMotionTimelineSeed } from "../editorial-remix/storyboard/motion-timeline-bridge";
import { peekPendingStudioScriptSeed } from "../lettering/studio-pending-script-seed";
import { StudioMultimodalConverterPanel } from "./StudioMultimodalConverterPanel";

afterEach(() => {
  window.sessionStorage.clear();
  cleanup();
});

describe("StudioMultimodalConverterPanel", () => {
  it("웹툰→웹소설 역변환과 드라마/영화/애니 .fountain·샷리스트 탭 전환을 동작시킨다", () => {
    render(<StudioMultimodalConverterPanel workTitle="네온 옥상 기록" />);

    expect(screen.getByTestId("converter-webnovel-stats").textContent).toContain("3컷");
    expect(screen.getByTestId("converter-webnovel-preview").textContent).toContain("[제1화] 네온 옥상 기록");
    expect(screen.getByTestId("converter-download-writerroom-json")).toBeTruthy();

    fireEvent.click(screen.getByTestId("converter-tab-production"));
    expect(screen.getByTestId("converter-fountain-preview").textContent).toContain("Title: 네온 옥상 기록");
    expect(screen.getByTestId("converter-download-fountain")).toBeTruthy();
    expect(screen.getByTestId("converter-download-shotlist-csv")).toBeTruthy();
    expect(screen.getByTestId("converter-download-shotlist-json")).toBeTruthy();
  });

  it("원클릭 캔버스 컷 넣기와 모션 웹툰 열기 시드를 스테이징하고 콜백을 호출한다", () => {
    const onInsertCanvasCuts = vi.fn();
    const onOpenMotionWebtoon = vi.fn();

    render(
      <StudioMultimodalConverterPanel
        workTitle="비 오는 날의 서점"
        onInsertCanvasCuts={onInsertCanvasCuts}
        onOpenMotionWebtoon={onOpenMotionWebtoon}
      />,
    );

    fireEvent.click(screen.getByTestId("converter-insert-canvas-btn"));
    expect(onInsertCanvasCuts).toHaveBeenCalledTimes(1);
    expect(peekPendingStudioScriptSeed()?.cutCount).toBe(3);

    fireEvent.click(screen.getByTestId("converter-stage-motion-btn"));
    expect(onOpenMotionWebtoon).toHaveBeenCalledTimes(1);
    expect(peekPendingMotionTimelineSeed()?.sourceTitleKo).toBe("비 오는 날의 서점");

    const openLink = screen.getByTestId("converter-open-motion-link");
    expect(openLink.getAttribute("href")).toBe("/studio/motion-webtoon");
  });
});
