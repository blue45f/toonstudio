import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";

import type { BubbleTextMeasurer } from "./studio-bubble-text-fit";
import type { DialogueTranslatePageLike } from "./studio-dialogue-locales";
import {
  buildEpisodeLocalizationExportBundle,
  buildEpisodeLocalizationZipBytes,
  describeSourceOcrRouting,
  extractEpisodeLocalizationSources,
  runEpisodeLocalizationBatch,
  toBubbleReflowLocale,
  type EpisodeLocalizationTranslateRequest,
} from "./studio-episode-localization-batch";

const stubMeasurer: BubbleTextMeasurer = {
  measureWidth: (text: string, fontSize: number) => text.length * fontSize * 0.52,
};

function samplePages(): DialogueTranslatePageLike[] {
  return [
    {
      id: "page-1",
      elements: [
        {
          id: "frame-1",
          type: "frame",
          x: 0,
          y: 0,
          width: 720,
          height: 1280,
        },
        {
          id: "b1",
          type: "bubble",
          frameId: "frame-1",
          text: "같이 가자!",
          x: 80,
          y: 120,
          width: 240,
          height: 110,
          fontSize: 22,
          fill: "#ffffff",
          textFill: "#111111",
          tail: "left",
          tailAnchorPoint: { x: 160, y: 420 },
          extraTails: [{ direction: "bottom", ratio: 0.72, length: 32, base: 18, side: "center" }],
          extraTailAnchorPoints: [{ x: 320, y: 430 }],
        },
        {
          id: "hidden-b",
          type: "bubble",
          text: "숨긴 대사",
          hidden: true,
        },
      ],
    },
    {
      id: "page-2",
      elements: [
        {
          id: "t1",
          type: "text",
          text: "다음 화에 계속",
          x: 60,
          y: 80,
          width: 200,
          height: 50,
          fontSize: 18,
          fill: "#111111",
        },
      ],
    },
  ];
}

describe("describeSourceOcrRouting / toBubbleReflowLocale", () => {
  it("원문 언어·세로쓰기 여부에 따라 3단 OCR 경로를 정직하게 분류한다", () => {
    const ko = describeSourceOcrRouting("ko", false);
    expect(ko.recommendedLane).toBe("onnx");
    expect(ko.canUseOnDeviceOnnx).toBe(true);
    expect(ko.requiresExternalConsent).toBe(false);

    const en = describeSourceOcrRouting("en", false);
    expect(en.recommendedLane).toBe("onnx");

    const ja = describeSourceOcrRouting("ja", false);
    expect(ja.recommendedLane).toBe("vision-server");
    expect(ja.canUseOnDeviceOnnx).toBe(false);
    expect(ja.requiresExternalConsent).toBe(true);
    expect(ja.reason).toContain("가나·한자");

    const zh = describeSourceOcrRouting("zh-Hans", false);
    expect(zh.recommendedLane).toBe("vision-server");

    const koVert = describeSourceOcrRouting("ko", true);
    expect(koVert.recommendedLane).toBe("vision-server");
    expect(koVert.reason).toContain("2.5");

    const th = describeSourceOcrRouting("th", false);
    expect(th.recommendedLane).toBe("text-fallback");
  });

  it("리플로우 지원 로케일만 반환하고 미지원 언어는 null이다", () => {
    expect(toBubbleReflowLocale("ko")).toBe("ko");
    expect(toBubbleReflowLocale("en-US")).toBe("en");
    expect(toBubbleReflowLocale("ja")).toBe("ja");
    expect(toBubbleReflowLocale("es")).toBe("es");
    expect(toBubbleReflowLocale("zh-Hans")).toBeNull();
    expect(toBubbleReflowLocale("fr")).toBeNull();
  });
});

describe("extractEpisodeLocalizationSources", () => {
  it("캔버스 대사(숨김·잠금 제외), OCR 초안, 붙여넣기 텍스트를 함께 수집한다", () => {
    const sources = extractEpisodeLocalizationSources({
      pages: samplePages(),
      ocrDrafts: [
        {
          id: "ocr-1",
          pageId: "page-1",
          pageIndex: 0,
          sourceText: "こんにちは",
          translation: null,
          confidence: 0.9,
          lowConfidence: false,
          placement: null,
          placementSource: "unplaced",
          status: null,
        },
      ],
      pastedText: "첫 줄\n\n둘째 줄",
      ocrOrigin: "vision-server",
    });

    expect(sources.map((s) => s.id)).toEqual(["b1", "t1", "ocr-1", "paste-1", "paste-2"]);
    expect(sources.find((s) => s.id === "b1")?.canCommitToCanvas).toBe(true);
    expect(sources.find((s) => s.id === "ocr-1")?.origin).toBe("vision-server");
    expect(sources.find((s) => s.id === "ocr-1")?.canCommitToCanvas).toBe(false);
    expect(sources.find((s) => s.id === "paste-1")?.origin).toBe("ocr-paste");
  });
});

describe("runEpisodeLocalizationBatch", () => {
  it("다중 언어 번역 → 일본어 세로쓰기 리플로우 + 다중 꼬리 재스냅 → QA → 내보내기(ZIP 포함)를 수행한다", async () => {
    const seenRequests: EpisodeLocalizationTranslateRequest[] = [];
    const result = await runEpisodeLocalizationBatch({
      pages: samplePages(),
      sourceLocale: "ko",
      targetLocales: ["en", "ja", "zh-Hans"],
      glossary: "민수: Minsu",
      verticalJapanese: true,
      resnapMultiTails: true,
      measurer: stubMeasurer,
      nowIso: () => "2026-12-28T00:00:00.000Z",
      translateChunk: async (req) => {
        seenRequests.push(req);
        const dict: Record<string, string> = {
          en: "Let's go together, right now!",
          ja: "「一緒に行こう…！」",
          "zh-Hans": "我们一起走吧！",
        };
        return {
          ok: true,
          data: {
            translations: req.items.map((it) => ({
              id: it.id,
              text: dict[req.targetLocale] ?? it.text,
            })),
          },
        };
      },
    });

    expect(result.ok).toBe(true);
    expect(result.cancelled).toBe(false);
    expect(seenRequests.every((r) => r.sourceLocaleLabel === "한국어")).toBe(true);

    const jaSummary = result.localeSummaries.find((s) => s.locale === "ja");
    expect(jaSummary?.status).toBe("ok");
    expect(jaSummary?.reflowApplied).toBe(true);
    expect(jaSummary?.multiTailResnappedCount).toBe(1);

    const jaBubble = result.pagesByLocale.ja?.[0]?.elements.find((el) => el.id === "b1");
    expect(jaBubble?.vertical).toBe(true);
    expect(jaBubble?.text).toBe("「一緒に行こう…！」");

    const zhSummary = result.localeSummaries.find((s) => s.locale === "zh-Hans");
    expect(zhSummary?.status).toBe("ok");
    expect(zhSummary?.reflowApplied).toBe(false);

    // 원문 스냅샷이 병합 결과 pages.dialogueI18n에 보존된다.
    expect(result.pages[0]?.dialogueI18n?.b1).toEqual({
      source: "같이 가자!",
      en: "Let's go together, right now!",
      ja: "「一緒に行こう…！」",
      "zh-Hans": "我们一起走吧！",
    });

    for (const locale of ["en", "ja", "zh-Hans"]) {
      expect(result.pagesByLocale[locale]?.[0]?.dialogueI18n?.b1).toEqual(result.pages[0]?.dialogueI18n?.b1);
    }
    expect(result.pagesByLocale.en?.[0]?.elements.find((el) => el.id === "b1")?.text).toBe("Let's go together, right now!");

    const bundle = buildEpisodeLocalizationExportBundle(result);
    const manifest = JSON.parse(bundle.manifestJson) as { schema: string; version: number; itemCount: number };
    expect(manifest.schema).toBe("toonstudio.episode-localization-bundle");
    expect(manifest.version).toBe(1);
    expect(manifest.itemCount).toBe(2);
    expect(bundle.csv.startsWith("\uFEFF")).toBe(true);
    expect(bundle.csv).toContain("zh-Hans");
    expect(bundle.xliffByLocale["zh-Hans"]).toContain('target-language="zh-Hans"');

    const zipBytes = await buildEpisodeLocalizationZipBytes(bundle);
    const unzipped = unzipSync(zipBytes);
    expect(Object.keys(unzipped).sort()).toEqual([
      "manifest.json",
      "pages-by-locale.json",
      "translations.csv",
      "xliff/en.xlf",
      "xliff/ja.xlf",
      "xliff/zh-Hans.xlf",
    ]);
    expect(strFromU8(unzipped["manifest.json"]!)).toContain("toonstudio.episode-localization-bundle");
  });

  it("청크 일부 실패 시 앞 청크 번역 결과를 보존(partial)하고 다른 언어는 계속 진행한다", async () => {
    const result = await runEpisodeLocalizationBatch({
      pages: samplePages(),
      sourceLocale: "ko",
      targetLocales: ["en", "ja"],
      chunkOptions: { maxItems: 1 },
      measurer: stubMeasurer,
      translateChunk: async (req) => {
        if (req.targetLocale === "en" && req.items[0]?.id === "t1") {
          return { ok: false, error: "일시적 오류" };
        }
        return { ok: true, data: { translations: req.items.map((it) => ({ id: it.id, text: `${req.targetLocale}:${it.text}` })) } };
      },
    });

    expect(result.ok).toBe(true);
    const en = result.localeSummaries.find((s) => s.locale === "en");
    expect(en?.status).toBe("partial");
    expect(en?.translatedCount).toBe(1);
    expect(en?.failedChunks).toBe(1);
    expect(en?.error).toBe("일시적 오류");
    expect(result.translationsByLocale.en?.b1).toBe("en:같이 가자!");
    expect(result.localeSummaries.find((s) => s.locale === "ja")?.status).toBe("ok");
  });

  it("AbortSignal 취소 시 이미 번역된 청크 결과를 보존하고 남은 언어를 cancelled로 남긴다", async () => {
    const controller = new AbortController();
    const result = await runEpisodeLocalizationBatch({
      pages: samplePages(),
      sourceLocale: "ko",
      targetLocales: ["en", "ja"],
      chunkOptions: { maxItems: 1 },
      signal: controller.signal,
      measurer: stubMeasurer,
      translateChunk: async (req) => {
        controller.abort();
        return { ok: true, data: { translations: req.items.map((it) => ({ id: it.id, text: `ok:${it.text}` })) } };
      },
    });

    expect(result.cancelled).toBe(true);
    expect(result.localeSummaries[0]?.status).toBe("partial");
    expect(result.localeSummaries[1]?.status).toBe("cancelled");
  });

  it("ocrRunner에서 한 장이 실패해도 ocrIssues로 기록하고 캔버스 번역은 이어간다", async () => {
    const readTarget = vi.fn().mockResolvedValueOnce({ ok: false, error: "429 한도 초과" });
    const result = await runEpisodeLocalizationBatch({
      pages: samplePages(),
      sourceLocale: "ja",
      targetLocales: ["ko"],
      measurer: stubMeasurer,
      ocrRunner: {
        mode: "vision-server",
        targets: [{ pageId: "page-1", pageIndex: 0, elementId: "img-1" }],
        readTarget,
      },
      translateChunk: async (req) => ({
        ok: true,
        data: { translations: req.items.map((it) => ({ id: it.id, text: `ko:${it.text}` })) },
      }),
    });

    expect(result.ocrIssues).toEqual([
      { pageId: "page-1", elementId: "img-1", lane: "vision-server", error: "429 한도 초과" },
    ]);
    expect(result.localeSummaries[0]?.status).toBe("ok");
    expect(result.sourceLocaleLabel).toBe("일본어");
  });

  it("compositeImagesByLocale가 있으면 images/{locale}/page-01.{ext} 경로로 level 0(STORE) 패키징한다", async () => {
    const result = await runEpisodeLocalizationBatch({
      pages: samplePages(),
      sourceLocale: "ko",
      targetLocales: ["en", "ja"],
      measurer: stubMeasurer,
      translateChunk: async (req) => ({
        ok: true,
        data: { translations: req.items.map((it) => ({ id: it.id, text: `${req.targetLocale}:${it.text}` })) },
      }),
    });

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const webpBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 8, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

    const bundle = buildEpisodeLocalizationExportBundle(result, {
      compositeImagesByLocale: {
        en: [
          { pageId: "page-1", pageIndex: 0, format: "png", mimeType: "image/png", width: 720, height: 1280, bytes: pngBytes },
          { pageId: "page-2", pageIndex: 1, format: "png", mimeType: "image/png", width: 720, height: 1280, bytes: pngBytes },
        ],
        ja: [
          { pageId: "page-1", pageIndex: 0, format: "webp", mimeType: "image/webp", width: 720, height: 1280, bytes: webpBytes },
        ],
      },
    });

    const manifest = JSON.parse(bundle.manifestJson) as { compositeImageCount?: number };
    expect(manifest.compositeImageCount).toBe(3);

    const zipBytes = await buildEpisodeLocalizationZipBytes(bundle);
    const unzipped = unzipSync(zipBytes);
    expect(unzipped["images/en/page-01.png"]).toEqual(pngBytes);
    expect(unzipped["images/en/page-02.png"]).toEqual(pngBytes);
    expect(unzipped["images/ja/page-01.webp"]).toEqual(webpBytes);

    // ZIP 로컬 헤더에서 이미지 엔트리의 compression method가 0(STORE)인지 바이트 단위로 검증한다.
    const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
    const compressionByName = new Map<string, number>();
    for (let offset = 0; offset + 30 <= zipBytes.length; ) {
      if (view.getUint32(offset, true) !== 0x04034b50) break;
      const method = view.getUint16(offset + 8, true);
      const compSize = view.getUint32(offset + 18, true);
      const nameLen = view.getUint16(offset + 26, true);
      const extraLen = view.getUint16(offset + 28, true);
      const name = strFromU8(zipBytes.subarray(offset + 30, offset + 30 + nameLen));
      compressionByName.set(name, method);
      offset += 30 + nameLen + extraLen + compSize;
    }
    expect(compressionByName.get("images/en/page-01.png")).toBe(0);
    expect(compressionByName.get("images/ja/page-01.webp")).toBe(0);
  });
});
