// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PageState } from "../project/page-state";

import type { BubbleTextMeasurer } from "./studio-bubble-text-fit";
import { StudioEpisodeLocalizationBatchSection } from "./StudioEpisodeLocalizationBatchSection";

const stubMeasurer: BubbleTextMeasurer = {
  measureWidth: (text: string, fontSize: number) => text.length * fontSize * 0.5,
};

function makePages(): PageState[] {
  return [
    {
      id: "p1",
      name: "1페이지",
      canvasH: 1200,
      bg: "#ffffff",
      bgGrad: null,
      groups: [],
      elements: [
        {
          id: "img-1",
          type: "image",
          name: "원고 1",
          src: "data:image/png;base64,iVBORw0KGgo=",
          x: 0,
          y: 0,
          width: 720,
          height: 1200,
          rotation: 0,
        },
        {
          id: "b1",
          type: "bubble",
          variant: "speech",
          text: "같이 가자!",
          x: 80,
          y: 120,
          width: 240,
          height: 110,
          fontSize: 22,
          fill: "#ffffff",
          textFill: "#111111",
          rotation: 0,
        },
      ],
    },
  ];
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StudioEpisodeLocalizationBatchSection", () => {
  it("3단 원문 경로 한계를 안내하고 일본어/세로쓰기는 외부 전송 동의 전 비전 OCR 버튼을 잠근다", () => {
    render(
      <StudioEpisodeLocalizationBatchSection
        pages={makePages()}
        configured
        activeLocale="source"
        glossary=""
        measurer={stubMeasurer}
      />,
    );

    expect(screen.getByText(/가나\/한자 0자/)).toBeTruthy();
    expect(screen.getByText(/2\.5 이상 건너뜀/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "온디바이스 OCR로 읽기 (₩0)" })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("원문 언어"), { target: { value: "ja" } });
    const visionButton = screen.getByRole("button", { name: "서버 비전 OCR로 읽기" }) as HTMLButtonElement;
    expect(visionButton.disabled).toBe(true);

    const consentCheckbox = screen.getByRole("checkbox", { name: /외부 서버 전송에 동의해요/ });
    fireEvent.click(consentCheckbox);
    expect(visionButton.disabled).toBe(false);
  });

  it("일괄 현지화 실행 후 QA 요약을 보여 주고 캔버스 반영과 CSV/JSON/XLIFF/ZIP 다운로드를 수행한다", async () => {
    const onCommitPages = vi.fn(() => true);
    const onSwitchLocale = vi.fn();
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const translateChunk = vi.fn(async (req) => ({
      ok: true as const,
      data: {
        translations: req.items.map((it: { id: string }) => ({
          id: it.id,
          text: req.targetLocale === "ja" ? "一緒に行こう！" : `${req.targetLocale}: Go!`,
        })),
      },
    }));

    render(
      <StudioEpisodeLocalizationBatchSection
        pages={makePages()}
        configured
        activeLocale="source"
        glossary=""
        measurer={stubMeasurer}
        onCommitPages={onCommitPages}
        onSwitchLocale={onSwitchLocale}
        translateChunk={translateChunk}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "일괄 현지화 실행" }));

    await waitFor(() => {
      expect(screen.getByRole("list", { name: "언어별 현지화 QA 요약" })).toBeTruthy();
    });
    expect(screen.getByText("일본어 · 완료")).toBeTruthy();
    expect(screen.getByText("영어 · 완료")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "전체 번역 캔버스에 반영" }));
    expect(onCommitPages).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "일본어 캔버스 반영" }));
    expect(onCommitPages).toHaveBeenCalledTimes(2);
    expect(onSwitchLocale).toHaveBeenCalledWith("ja");

    fireEvent.click(screen.getByRole("button", { name: "JSON" }));
    fireEvent.click(screen.getByRole("button", { name: "CSV" }));
    fireEvent.click(screen.getByRole("button", { name: "XLIFF" }));
    fireEvent.click(screen.getByRole("button", { name: "ZIP" }));

    await waitFor(() => {
      expect(createObjectUrl).toHaveBeenCalledTimes(4);
    });
  });
});
