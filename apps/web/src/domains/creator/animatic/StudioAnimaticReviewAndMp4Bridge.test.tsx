// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioAnimaticTimelineDialog } from "../timeline/StudioAnimaticTimelineDialog";
import {
  addAnimaticReviewPin,
  convertAnimaticPagesToShortsCuts,
  exportAnimaticWebCodecsBundle,
  removeAnimaticReviewPin,
  toggleAnimaticReviewPinResolved,
} from "./studio-animatic-mp4-pin-bridge";

describe("애니매틱 WebCodecs MP4/WAV/SRT 내보내기 & 타임코드 검수 핀", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("페이지와 검수 핀을 쇼츠 컷 입력으로 변환하고 실제 MP4/WAV/SRT 패키지를 생성한다", async () => {
    const pages = [
      { id: "p1", name: "오프닝 옥상", canvasH: 1350 },
      { id: "p2", name: "클라이맥스", canvasH: 1350 },
    ];
    let pins = addAnimaticReviewPin([], { timeMs: 650, xPct: 35, yPct: 48, commentKo: "표정 여운 강조" });
    pins = toggleAnimaticReviewPinResolved(pins, pins[0]!.id);
    expect(pins[0]!.resolved).toBe(true);

    const cuts = convertAnimaticPagesToShortsCuts(pages, pins);
    expect(cuts).toHaveLength(2);
    expect(cuts[0]?.dialogue).toContain("표정 여운 강조");

    const bundle = await exportAnimaticWebCodecsBundle(pages, "테스트작품", pins);
    expect(bundle.frameCount).toBeGreaterThan(10);
    expect(bundle.mp4Blob.size).toBeGreaterThan(0);
    expect(bundle.srtBlob.size).toBeGreaterThan(0);
    expect(bundle.wavBlob?.size ?? 0).toBeGreaterThan(0);
    expect(bundle.mp4FileName).toMatch(/\.mp4$/u);
    expect(bundle.srtFileName).toMatch(/\.srt$/u);

    pins = removeAnimaticReviewPin(pins, pins[0]!.id);
    expect(pins).toHaveLength(0);
  });

  it("다이얼로그 프리뷰 오버레이 클릭으로 타임코드 핀을 추가하고 MP4 내보내기 버튼을 실행한다", async () => {
    const createUrl = vi.fn(() => "blob:anim-mp4");
    const revokeUrl = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createUrl });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeUrl });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <StudioAnimaticTimelineDialog
        open
        workScope="anim-test-scope"
        pages={[{ id: "page-1", name: "첫 컷", canvasH: 1350 }]}
        isMobile
        onClose={vi.fn()}
      />,
    );

    const overlay = await screen.findByTestId("animatic-preview-pin-overlay");
    vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, width: 200, height: 300, right: 200, bottom: 300,
      toJSON: () => ({}),
    } as DOMRect);

    fireEvent.click(overlay, { clientX: 80, clientY: 120 });
    await waitFor(() => expect(screen.getByTestId("animatic-pin-row-0")).toBeTruthy());

    fireEvent.change(screen.getByTestId("animatic-pin-comment-input"), { target: { value: "카메라 팬 조금 느리게" } });
    fireEvent.click(screen.getByTestId("animatic-add-pin-btn"));
    expect(screen.getByTestId("animatic-pin-row-1").textContent).toContain("카메라 팬 조금 느리게");

    fireEvent.click(screen.getByTestId("animatic-export-mp4-btn"));
    await waitFor(() => expect(screen.getByTestId("animatic-export-status")).toBeTruthy());
    expect(screen.getByTestId("animatic-download-mp4-btn")).toBeTruthy();
    expect(screen.getByTestId("animatic-download-srt-btn")).toBeTruthy();
    expect(clickSpy).toHaveBeenCalled();
  });
});
