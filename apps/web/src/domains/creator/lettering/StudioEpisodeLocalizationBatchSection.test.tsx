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
    const onCommitPages = vi.fn<(pages: PageState[]) => boolean>(() => true);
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

    const panel = (pages: PageState[]) => (
      <StudioEpisodeLocalizationBatchSection
        pages={pages}
        configured
        activeLocale="source"
        glossary=""
        measurer={stubMeasurer}
        onCommitPages={onCommitPages}
        onSwitchLocale={onSwitchLocale}
        translateChunk={translateChunk}
      />
    );
    const { rerender } = render(panel(makePages()));

    fireEvent.click(screen.getByRole("button", { name: "일괄 현지화 실행" }));

    await waitFor(() => {
      expect(screen.getByRole("list", { name: "언어별 현지화 QA 요약" })).toBeTruthy();
    });
    expect(screen.getByText("일본어 · 완료")).toBeTruthy();
    expect(screen.getByText("영어 · 완료")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "전체 번역 캔버스에 반영" }));
    expect(onCommitPages).toHaveBeenCalledTimes(1);
    rerender(panel(onCommitPages.mock.calls[0]![0]));

    fireEvent.click(screen.getByRole("button", { name: "일본어 캔버스 반영" }));
    expect(onCommitPages).toHaveBeenCalledTimes(2);
    expect(onSwitchLocale).toHaveBeenCalledWith("ja");
    rerender(panel(onCommitPages.mock.calls[1]![0]));

    fireEvent.click(screen.getByRole("button", { name: "영어 캔버스 반영" }));
    expect(onCommitPages).toHaveBeenCalledTimes(3);
    expect(onSwitchLocale).toHaveBeenCalledWith("en");
    rerender(panel(onCommitPages.mock.calls[2]![0].map((page) => ({ ...page, name: "변경한 페이지" }))));
    fireEvent.click(screen.getByRole("button", { name: "일본어 캔버스 반영" }));
    expect(onCommitPages).toHaveBeenCalledTimes(3);

    fireEvent.click(screen.getByRole("button", { name: "JSON" }));
    fireEvent.click(screen.getByRole("button", { name: "CSV" }));
    expect(screen.getByText(/전체 언어는 ZIP을 이용해 주세요/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "첫 언어 XLIFF" }));
    fireEvent.click(screen.getByRole("button", { name: "ZIP" }));

    await waitFor(() => {
      expect(createObjectUrl).toHaveBeenCalledTimes(4);
    });
  });

  it.each(["during", "after"] as const)("원고가 번역 %s 변경되면 전체·언어별 결과 적용을 막고 내보내기를 유지한다", async (timing) => {
    const onCommitPages = vi.fn(() => true);
    const onSwitchLocale = vi.fn();
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const translateChunk = vi.fn(async (req) => {
      await pending;
      return { ok: true as const, data: { translations: req.items.map((item: { id: string }) => ({
        id: item.id, text: `${req.targetLocale}: Go!`,
      })) } };
    });
    const initialPages = makePages();
    const editedPages = initialPages.map((page) => ({ ...page, name: "변경한 페이지" }));
    const panel = (pages: PageState[]) => (
      <StudioEpisodeLocalizationBatchSection pages={pages} configured activeLocale="source" glossary=""
        measurer={stubMeasurer} onCommitPages={onCommitPages} onSwitchLocale={onSwitchLocale} translateChunk={translateChunk} />
    );
    const { rerender } = render(panel(initialPages));
    fireEvent.click(screen.getByRole("button", { name: "일괄 현지화 실행" }));
    if (timing === "during") rerender(panel(editedPages));
    finish();
    await screen.findByRole("list", { name: "언어별 현지화 QA 요약" });
    if (timing === "after") rerender(panel(editedPages));
    fireEvent.click(screen.getByRole("button", { name: "전체 번역 캔버스에 반영" }));
    fireEvent.click(screen.getByRole("button", { name: "일본어 캔버스 반영" }));
    expect(onCommitPages).not.toHaveBeenCalled();
    expect(onSwitchLocale).not.toHaveBeenCalled();
    expect(screen.getByText(/현재 원고 기준으로 다시 현지화/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "JSON" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "ZIP" })).toBeTruthy();
  });

  it.each([false, true])("취소 전 완료된 번역은 같은 원고에만 반영한다 (changed=%s)", async (changed) => {
    const onCommitPages = vi.fn<(pages: PageState[]) => boolean>(() => true);
    const onSwitchLocale = vi.fn();
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const translateChunk = vi.fn(async (req) => {
      await pending;
      return { ok: true as const, data: { translations: req.items.map((item: { id: string }) => ({
        id: item.id, text: "Go!",
      })) } };
    });
    const initialPages = makePages();
    const panel = (pages: PageState[]) => (
      <StudioEpisodeLocalizationBatchSection pages={pages} configured activeLocale="source" glossary=""
        measurer={stubMeasurer} onCommitPages={onCommitPages} onSwitchLocale={onSwitchLocale} translateChunk={translateChunk} />
    );
    const { rerender } = render(panel(initialPages));
    fireEvent.click(screen.getByRole("button", { name: "일괄 현지화 실행" }));
    await waitFor(() => expect(translateChunk).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "실행 취소" }));
    finish();
    await screen.findByText("영어 · 부분 완료");
    if (changed) rerender(panel(initialPages.map((page) => ({ ...page, name: "변경한 페이지" }))));
    fireEvent.click(screen.getByRole("button", { name: "전체 번역 캔버스에 반영" }));
    if (!changed) rerender(panel(onCommitPages.mock.calls[0]![0]));
    fireEvent.click(screen.getByRole("button", { name: "영어 캔버스 반영" }));
    expect(onCommitPages).toHaveBeenCalledTimes(changed ? 0 : 2);
    expect(onSwitchLocale).toHaveBeenCalledTimes(changed ? 0 : 1);
    if (!changed) expect(onSwitchLocale).toHaveBeenCalledWith("en");
    expect(screen.getByRole("button", { name: "ZIP" })).toBeTruthy();
  });

  it("원문 언어·선택 이미지·이미지 원본이 바뀌면 외부 전송 동의를 false로 자동 초기화한다", () => {
    const pagesWithTwoImages = makePages();
    pagesWithTwoImages[0]!.elements.push({
      id: "img-2",
      type: "image",
      name: "원고 2",
      src: "data:image/png;base64,AAAA",
      x: 0,
      y: 0,
      width: 720,
      height: 1200,
      rotation: 0,
    });

    const { rerender } = render(
      <StudioEpisodeLocalizationBatchSection
        pages={pagesWithTwoImages}
        configured
        activeLocale="source"
        glossary=""
        measurer={stubMeasurer}
      />,
    );

    const localeSelect = screen.getByLabelText("원문 언어");
    fireEvent.change(localeSelect, { target: { value: "ja" } });
    const getConsent = () => screen.getByRole("checkbox", { name: /외부 서버 전송에 동의해요/ }) as HTMLInputElement;
    const getVisionBtn = () => screen.getByRole("button", { name: "서버 비전 OCR로 읽기" }) as HTMLButtonElement;

    fireEvent.click(getConsent());
    expect(getConsent().checked).toBe(true);
    expect(getVisionBtn().disabled).toBe(false);

    // 원문 언어 변경 → 동의 해제
    fireEvent.change(localeSelect, { target: { value: "zh-Hans" } });
    expect(getConsent().checked).toBe(false);
    expect(getVisionBtn().disabled).toBe(true);

    // 이전 언어로 돌아가도 해제 유지
    fireEvent.change(localeSelect, { target: { value: "ja" } });
    expect(getConsent().checked).toBe(false);

    // 대상 이미지 변경 → 동의 해제
    fireEvent.click(getConsent());
    expect(getConsent().checked).toBe(true);
    fireEvent.change(screen.getByLabelText("OCR 대상 이미지"), { target: { value: "img-2" } });
    expect(getConsent().checked).toBe(false);
    expect(getVisionBtn().disabled).toBe(true);

    // 같은 elementId의 이미지 src 변경 → 동의 해제
    fireEvent.click(getConsent());
    expect(getConsent().checked).toBe(true);
    const updatedSrcPages = makePages();
    updatedSrcPages[0]!.elements.push({
      id: "img-2",
      type: "image",
      name: "원고 2",
      src: "data:image/png;base64,BBBB",
      x: 0,
      y: 0,
      width: 720,
      height: 1200,
      rotation: 0,
    });
    rerender(
      <StudioEpisodeLocalizationBatchSection
        pages={updatedSrcPages}
        configured
        activeLocale="source"
        glossary=""
        measurer={stubMeasurer}
      />,
    );
    expect(getConsent().checked).toBe(false);
    expect(getVisionBtn().disabled).toBe(true);
  });

  it("단일 대상 언어만 선택하면 기본 XLIFF 버튼 라벨을 표시하고 다중 언어 안내를 숨긴다", async () => {
    const translateChunk = vi.fn(async (req) => ({
      ok: true as const,
      data: { translations: req.items.map((it: { id: string }) => ({ id: it.id, text: "Let's go!" })) },
    }));
    render(
      <StudioEpisodeLocalizationBatchSection
        pages={makePages()}
        configured
        activeLocale="source"
        glossary=""
        measurer={stubMeasurer}
        translateChunk={translateChunk}
      />,
    );

    fireEvent.click(screen.getByRole("checkbox", { name: "일본어" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "스페인어" }));
    fireEvent.click(screen.getByRole("button", { name: "일괄 현지화 실행" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "XLIFF" })).toBeTruthy();
    });
    expect(screen.queryByText(/전체 언어는 ZIP을 이용해 주세요/)).toBeNull();
  });
});
