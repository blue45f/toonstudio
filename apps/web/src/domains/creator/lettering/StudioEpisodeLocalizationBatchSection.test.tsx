// @vitest-environment jsdom

import { unzipSync } from "fflate";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PageState } from "../project/page-state";
import type { BubbleEl, ImageEl } from "../studio-element-model";

import type { BubbleTextMeasurer } from "./studio-bubble-text-fit";
import * as ocrActions from "./studio-dialogue-ocr-actions";
import { createStudioDialogueOcrDraftSources } from "./studio-dialogue-ocr-commit-plan";
import * as visionOcr from "./studio-dialogue-vision-ocr";
import { StudioEpisodeLocalizationBatchSection } from "./StudioEpisodeLocalizationBatchSection";
import { REVERSE_WORLDVIEW_REPORT_STORAGE_KEY } from "./studio-worldview-glossary-binding";

const stubMeasurer: BubbleTextMeasurer = {
  measureWidth: (text: string, fontSize: number) => text.length * fontSize * 0.5,
};

const VALID_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

function makePages(includeBubble = true): PageState[] {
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
        ...(includeBubble
          ? [
              {
                id: "b1",
                type: "bubble" as const,
                variant: "speech" as const,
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
            ]
          : []),
      ],
    },
  ];
}

afterEach(() => {
  cleanup();
  localStorage.clear();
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

  it("일괄 현지화 실행 후 언어별 캔버스 반영은 호스트 onSwitchLocale(locale, base) 1회 호출로 페이지 커밋과 활성 로케일을 원자 갱신한다", async () => {
    const onCommitPages = vi.fn<(pages: PageState[]) => boolean>(() => true);
    const onSwitchLocale = vi.fn<(locale: string, base?: readonly PageState[]) => boolean>((_locale, base) => Boolean(base));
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
    expect(onSwitchLocale).toHaveBeenCalledTimes(1);
    expect(onCommitPages).toHaveBeenCalledTimes(1);
    expect(onSwitchLocale.mock.calls[0]![0]).toBe("ja");
    const jaCommitted = onSwitchLocale.mock.calls[0]![1]! as PageState[];
    const jaBubble = jaCommitted[0]!.elements.find((el) => el.id === "b1") as BubbleEl;
    expect(jaBubble.text).toBe("一緒に行こう！");
    expect(jaBubble.vertical).toBe(true);
    expect(jaCommitted[0]!.dialogueI18n?.b1?.ja).toBe("一緒に行こう！");
    expect(jaCommitted[0]!.dialogueI18n?.b1?.en).toBe("en: Go!");
    rerender(panel(jaCommitted));

    fireEvent.click(screen.getByRole("button", { name: "영어 캔버스 반영" }));
    expect(onSwitchLocale).toHaveBeenCalledTimes(2);
    expect(onCommitPages).toHaveBeenCalledTimes(1);
    expect(onSwitchLocale.mock.calls[1]![0]).toBe("en");
    const enCommitted = onSwitchLocale.mock.calls[1]![1]! as PageState[];
    const enBubble = enCommitted[0]!.elements.find((el) => el.id === "b1") as BubbleEl;
    expect(enBubble.text).toBe("en: Go!");
    expect(enCommitted[0]!.dialogueI18n?.b1?.en).toBe("en: Go!");

    // 외부 편집이 발생하면 이전 결과 반영을 막는다.
    rerender(panel(enCommitted.map((page) => ({ ...page, name: "변경한 페이지" }))));
    fireEvent.click(screen.getByRole("button", { name: "일본어 캔버스 반영" }));
    expect(onSwitchLocale).toHaveBeenCalledTimes(2);
    expect(onCommitPages).toHaveBeenCalledTimes(1);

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
      return {
        ok: true as const,
        data: {
          translations: req.items.map((item: { id: string }) => ({
            id: item.id,
            text: `${req.targetLocale}: Go!`,
          })),
        },
      };
    });
    const initialPages = makePages();
    const editedPages = initialPages.map((page) => ({ ...page, name: "변경한 페이지" }));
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
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const translateChunk = vi.fn(async (req) => {
      await pending;
      return {
        ok: true as const,
        data: {
          translations: req.items.map((item: { id: string }) => ({
            id: item.id,
            text: "Go!",
          })),
        },
      };
    });
    const initialPages = makePages();
    const panel = (pages: PageState[]) => (
      <StudioEpisodeLocalizationBatchSection
        pages={pages}
        configured
        activeLocale="source"
        glossary=""
        measurer={stubMeasurer}
        onCommitPages={onCommitPages}
        translateChunk={translateChunk}
      />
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
    expect(screen.getByRole("button", { name: "ZIP" })).toBeTruthy();
  });

  it("구워진 이미지 ONNX 스캔 후 권리 확인 → 자동 클리닝·식자 승격 → 일괄 번역 → 1클릭 원본 복원까지 이어진다", async () => {
    const initialPages = makePages(false);
    const block = {
      id: "b1",
      kind: "bubble-text" as const,
      order: 0,
      text: "구워진 대사!",
      confidence: 0.95,
      lineHeight: 24,
      textBox: { x1: 100, y1: 100, x2: 280, y2: 170 },
      textBoxes: [{ x1: 100, y1: 100, x2: 280, y2: 170 }],
      container: { x1: 70, y1: 70, x2: 310, y2: 200 },
      lines: [{ box: { x1: 100, y1: 100, x2: 280, y2: 170 }, text: "구워진 대사!", confidence: 0.95 }],
      colors: { background: { r: 255, g: 255, b: 255 }, ink: { r: 17, g: 17, b: 17 }, backgroundSpread: 0 },
    };
    const scanSources = createStudioDialogueOcrDraftSources({
      sourceElementId: "img-1",
      pageId: "p1",
      knownSrcs: new Set(["data:image/png;base64,iVBORw0KGgo="]),
      result: { width: 720, height: 1200, blocks: [block] },
    });

    vi.spyOn(ocrActions, "scanStudioDialogueOcrSource").mockResolvedValue({
      sourceElementId: "img-1",
      pageId: "p1",
      drafts: [
        {
          id: "img-1-ocr-1",
          pageId: "p1",
          pageIndex: 0,
          sourceText: "구워진 대사!",
          translation: null,
          confidence: 0.95,
          lowConfidence: false,
          placement: { x: 100, y: 100, width: 180, height: 70, source: "ocr-box" },
          placementSource: "ocr-box",
          status: null,
        },
      ],
      sources: scanSources,
      summary: { sourceElementId: "img-1", bubbles: 1, blocks: 1, skippedVertical: 0, skippedEmpty: 0, totalMs: 12 },
    });

    const eraseOnnxBlocks = vi.fn(async () => ({
      src: "data:image/png;base64,CLEAN_BAKED",
      width: 720,
      height: 1200,
    }));
    const onCommitPages = vi.fn<(pages: PageState[]) => boolean>(() => true);
    const translateChunk = vi.fn(async (req) => ({
      ok: true as const,
      data: {
        translations: req.items.map((it: { id: string }) => ({
          id: it.id,
          text: req.targetLocale === "ja" ? "焼き込みセリフ！" : "Baked line!",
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
        translateChunk={translateChunk}
        cleanerDeps={{ eraseOnnxBlocks }}
      />
    );
    const { rerender } = render(panel(initialPages));

    fireEvent.click(screen.getByRole("button", { name: "온디바이스 OCR로 읽기 (₩0)" }));
    await screen.findByText(/온디바이스 OCR로 1개 대사를 읽었어요/);

    // 자동 클리닝 토글 ON → 권리 확인 체크 전에는 실행 버튼 잠금(fail-closed).
    fireEvent.click(screen.getByRole("checkbox", { name: "구워진 말풍선/효과음 자동 클리닝 + 식자 승격" }));
    const runBtn = screen.getByRole("button", { name: "일괄 현지화 실행" }) as HTMLButtonElement;
    expect(runBtn.disabled).toBe(true);

    fireEvent.click(screen.getByRole("checkbox", { name: /원본 이미지 편집 권리를 확인했어요/ }));
    expect(runBtn.disabled).toBe(false);

    fireEvent.click(runBtn);
    await screen.findByRole("list", { name: "언어별 현지화 QA 요약" });
    expect(eraseOnnxBlocks).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "일본어 캔버스 반영" }));
    expect(onCommitPages).toHaveBeenCalledTimes(1);
    const committed = onCommitPages.mock.calls[0]![0];
    expect((committed[0]!.elements.find((el) => el.id === "img-1") as ImageEl).src).toBe("data:image/png;base64,CLEAN_BAKED");
    expect(committed[0]!.elements.some((el) => el.id === "img-1-ocr-original")).toBe(true);
    const promotedJa = committed[0]!.elements.find((el) => el.id === "ocr:img-1-ocr-1") as BubbleEl;
    expect(promotedJa.text).toBe("焼き込みセリフ！");
    expect(promotedJa.vertical).toBe(true);

    // 백업이 존재하면 1클릭 원본 복원 버튼이 표시되고 원본 src를 복구한다.
    rerender(panel(committed));
    fireEvent.click(screen.getByRole("button", { name: "원본 이미지 복원" }));
    expect(onCommitPages).toHaveBeenCalledTimes(2);
    const restored = onCommitPages.mock.calls[1]![0];
    expect((restored[0]!.elements.find((el) => el.id === "img-1") as ImageEl).src).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(restored[0]!.elements.some((el) => el.id === "img-1-ocr-original")).toBe(false);
  });

  it("서버 비전 OCR 스캔·자동 클리닝·번역 반영 후 1클릭 복원 시 ocr:<sourceElementId>-vision-* 말풍선과 dialogueI18n이 함께 제거된다", async () => {
    const initialPages = makePages(false);
    vi.spyOn(visionOcr, "recognizeDialogueImageWithVisionOcr").mockResolvedValue({
      ok: true,
      model: "vision-test",
      blocks: [
        {
          id: "srv-empty",
          text: "   ",
          kind: "bubble-text",
          box: { x: 4 / 72, y: 2 / 72, width: 12 / 72, height: 10 / 72 },
        },
        {
          id: "srv-lower",
          text: "下のセリフ",
          kind: "bubble-text",
          writingMode: "vertical-rl",
          box: { x: 24 / 72, y: 42 / 72, width: 20 / 72, height: 18 / 72 },
        },
        {
          id: "srv-upper",
          text: "上のセリフ",
          kind: "free-text",
          writingMode: "vertical-rl",
          box: { x: 24 / 72, y: 8 / 72, width: 20 / 72, height: 18 / 72 },
        },
      ],
    });

    const width = 72;
    const height = 72;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const off = (y * width + x) * 4;
        const isStroke = x >= 28 && x <= 40 && ((y >= 12 && y <= 22) || (y >= 46 && y <= 56));
        data[off] = isStroke ? 225 : 220;
        data[off + 1] = isStroke ? 25 : 235;
        data[off + 2] = isStroke ? 25 : 248;
        data[off + 3] = 255;
      }
    }

    const onCommitPages = vi.fn<(pages: PageState[]) => boolean>(() => true);
    const translateChunk = vi.fn(async (req) => ({
      ok: true as const,
      data: {
        translations: req.items.map((it: { id: string; text: string }) => ({
          id: it.id,
          text: `${req.targetLocale}:${it.text}`,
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
        translateChunk={translateChunk}
        cleanerDeps={{
          decodeImageRgba: async () => ({ width, height, data }),
          encodeRgbaToPngDataUrl: async () => "data:image/png;base64,CLEAN_VISION",
        }}
      />
    );
    const { rerender } = render(panel(initialPages));

    fireEvent.change(screen.getByLabelText("원문 언어"), { target: { value: "ja" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /외부 서버 전송에 동의해요/ }));
    fireEvent.click(screen.getByRole("button", { name: "서버 비전 OCR로 읽기" }));
    await screen.findByText(/서버 비전 OCR로 2개 대사를 읽었어요/);

    fireEvent.click(screen.getByRole("checkbox", { name: "구워진 말풍선/효과음 자동 클리닝 + 식자 승격" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /원본 이미지 편집 권리를 확인했어요/ }));
    fireEvent.click(screen.getByRole("button", { name: "일괄 현지화 실행" }));
    await screen.findByRole("list", { name: "언어별 현지화 QA 요약" });

    fireEvent.click(screen.getByRole("button", { name: "영어 캔버스 반영" }));
    expect(onCommitPages).toHaveBeenCalledTimes(1);
    const committed = onCommitPages.mock.calls[0]![0];
    expect((committed[0]!.elements.find((el) => el.id === "img-1") as ImageEl).src).toBe("data:image/png;base64,CLEAN_VISION");
    expect(committed[0]!.elements.some((el) => el.id === "img-1-ocr-original")).toBe(true);
    const bubble2 = committed[0]!.elements.find((el) => el.id === "ocr:img-1-vision-2") as BubbleEl;
    const bubble3 = committed[0]!.elements.find((el) => el.id === "ocr:img-1-vision-3") as BubbleEl;
    expect(bubble2?.text).toBe("en:下のセリフ");
    expect(bubble3?.text).toBe("en:上のセリフ");
    expect(committed[0]!.dialogueI18n?.["ocr:img-1-vision-2"]?.en).toBe("en:下のセリフ");
    expect(committed[0]!.dialogueI18n?.["ocr:img-1-vision-3"]?.en).toBe("en:上のセリフ");

    rerender(panel(committed));
    fireEvent.click(screen.getByRole("button", { name: "원본 이미지 복원" }));
    expect(onCommitPages).toHaveBeenCalledTimes(2);
    const restored = onCommitPages.mock.calls[1]![0];
    expect((restored[0]!.elements.find((el) => el.id === "img-1") as ImageEl).src).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(restored[0]!.elements.some((el) => el.id === "img-1-ocr-original")).toBe(false);
    expect(restored[0]!.elements.some((el) => el.id.startsWith("ocr:img-1-vision-"))).toBe(false);
    expect(restored[0]!.dialogueI18n).toBeUndefined();
  });

  it("다국어 완성본 이미지 렌더·내려받기 버튼으로 언어별 합성 PNG가 담긴 ZIP을 내려받는다", async () => {
    const blobs: Blob[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return "blob:composite-zip";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const rasterizePage = vi.fn(async (req) => ({
      bytes: VALID_PNG_BYTES,
      width: 720,
      height: 1200,
      mimeType: req.mimeType,
    }));

    render(
      <StudioEpisodeLocalizationBatchSection
        pages={makePages()}
        configured
        activeLocale="source"
        glossary=""
        measurer={stubMeasurer}
        translateChunk={async (req) => ({
          ok: true,
          data: { translations: req.items.map((it) => ({ id: it.id, text: `${req.targetLocale}: Go` })) },
        })}
        compositeRenderDeps={{ rasterizePage }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "일괄 현지화 실행" }));
    await screen.findByRole("list", { name: "언어별 현지화 QA 요약" });

    fireEvent.click(screen.getByRole("button", { name: "다국어 완성본 이미지 렌더·내려받기" }));
    await screen.findByText(/다국어 완성본 이미지 3장을 ZIP으로 내려받았어요/);

    expect(rasterizePage).toHaveBeenCalledTimes(3);
    expect(blobs).toHaveLength(1);
    const zipBytes = new Uint8Array(await blobs[0]!.arrayBuffer());
    const unpacked = unzipSync(zipBytes);
    expect(unpacked["images/en/page-01.png"]).toEqual(VALID_PNG_BYTES);
    expect(unpacked["images/ja/page-01.png"]).toEqual(VALID_PNG_BYTES);
    expect(unpacked["images/es/page-01.png"]).toEqual(VALID_PNG_BYTES);
  });

  it("역세계관 용어집 자동 바인딩 버튼으로 저장된 세계관 용어를 불러와 일괄 번역 요청 glossary에 전달한다", async () => {
    localStorage.setItem(
      REVERSE_WORLDVIEW_REPORT_STORAGE_KEY,
      JSON.stringify({
        projectTitle: "별빛 성좌",
        characters: [{ id: "c1", name: "강민수", aliases: [], mentionCount: 10, dialogueLineCount: 8, episodeNumbers: [1], basis: "measured", evidence: [] }],
        factions: [{ id: "f1", name: "백야단", kind: "faction", count: 3, episodeNumbers: [1], basis: "measured", evidence: [] }],
        locations: [],
        props: [],
        voiceFingerprints: [
          {
            characterId: "c1",
            characterName: "강민수",
            lineCount: 8,
            averageLengthChars: 14,
            dominantRegister: "banmal",
            registerCounts: { banmal: 8, haeyo: 0, hapsyo: 0, haoche: 0, archaic: 0, neutral: 0 },
            registerRatios: { banmal: 1, haeyo: 0, hapsyo: 0, haoche: 0, archaic: 0, neutral: 0 },
            topEndings: [{ term: "~야", count: 4 }],
            addressTerms: [{ term: "형", count: 3 }],
            signatureWords: [],
            suggestedForbiddenWords: [],
            basis: "measured",
            sampleQuotes: [],
          },
        ],
      }),
    );

    const onGlossaryChange = vi.fn();
    const seenGlossaries: string[] = [];
    render(
      <StudioEpisodeLocalizationBatchSection
        pages={makePages()}
        configured
        activeLocale="source"
        glossary="기존용어: Existing"
        onGlossaryChange={onGlossaryChange}
        measurer={stubMeasurer}
        translateChunk={async (req) => {
          seenGlossaries.push(req.glossary);
          return {
            ok: true,
            data: { translations: req.items.map((it) => ({ id: it.id, text: "Go!" })) },
          };
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "역세계관 용어집 자동 바인딩" }));
    expect(onGlossaryChange).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/역세계관 용어 2건·말투 메모 1건을 일괄 번역 용어집에 바인딩했어요/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "일괄 현지화 실행" }));
    await screen.findByRole("list", { name: "언어별 현지화 QA 요약" });

    expect(seenGlossaries.length).toBeGreaterThan(0);
    expect(seenGlossaries[0]).toContain("기존용어: Existing");
    expect(seenGlossaries[0]).toContain("강민수:");
    expect(seenGlossaries[0]).toContain("백야단:");
    expect(seenGlossaries[0]).toContain("반말");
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

    fireEvent.change(localeSelect, { target: { value: "zh-Hans" } });
    expect(getConsent().checked).toBe(false);
    expect(getVisionBtn().disabled).toBe(true);

    fireEvent.change(localeSelect, { target: { value: "ja" } });
    expect(getConsent().checked).toBe(false);

    fireEvent.click(getConsent());
    expect(getConsent().checked).toBe(true);
    fireEvent.change(screen.getByLabelText("OCR 대상 이미지"), { target: { value: "img-2" } });
    expect(getConsent().checked).toBe(false);
    expect(getVisionBtn().disabled).toBe(true);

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
