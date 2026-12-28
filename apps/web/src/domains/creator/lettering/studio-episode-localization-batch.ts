/**
 * 회차 단위 AI 즉시 로컬화 일괄 처리 순수 코어.
 *
 * - 원문 경로 3단 안내(온디바이스 ONNX / 서버 비전 OCR / 캔버스 대사·붙여넣기 폴백).
 * - 다중 페이지 OCR(선택) → 대상 언어별 청크 번역 → 리플로우·다중 꼬리 재스냅 → 현지화 QA.
 * - AbortSignal·부분 성공 보존 및 manifest/pages/CSV/XLIFF 1.2 번들과 동적 fflate ZIP 생성.
 */
import { parseStudioTranslationMemoryGlossaryText } from "../studio-translation-glossary";
import type { BubbleReflowLocale } from "./multilingual-bubble-tategaki";
import { reflowAndSnapPagesForLocale } from "./studio-bubble-multitail-reflow-sync";
import type { BubbleTextMeasurer, BubbleWebtoonTheme } from "./studio-bubble-text-fit";
import { collectDialogueItems, type DialogueBatchItem } from "./studio-dialogue-batch";
import { buildOcrImportDrafts, normalizeOcrText, type OcrImportDraft, type OcrPageInput } from "./studio-dialogue-ocr-import";
import {
  applyDialogueTranslations,
  switchDialogueLocale,
  type DialogueTranslatePageLike,
  type DialogueTranslationResultItem,
} from "./studio-dialogue-locales";
import { SOURCE_LOCALE } from "./studio-dialogue-source-locale";
import { chunkDialogueItemsForTranslation, localeLabel, type ChunkOptions } from "./studio-dialogue-translate";
import { runStudioLocalizationQa } from "./studio-localization-qa";

export type EpisodeOcrLane = "onnx" | "vision-server" | "text-fallback";
export type EpisodeSourceOrigin = "canvas" | "on-device-onnx" | "vision-server" | "ocr-paste";

export interface SourceOcrRoutingGuide {
  readonly recommendedLane: EpisodeOcrLane;
  readonly canUseOnDeviceOnnx: boolean;
  readonly requiresExternalConsent: boolean;
  readonly reason: string;
}

export interface EpisodeLocalizationSourceItem { readonly id: string; readonly pageId: string; readonly pageIndex: number; readonly text: string; readonly elType: "bubble" | "text"; readonly origin: EpisodeSourceOrigin; readonly canCommitToCanvas: boolean; }
export interface EpisodeLocalizationOcrIssue { readonly pageId: string; readonly elementId?: string; readonly lane: EpisodeOcrLane; readonly error: string; }

export interface EpisodeLocalizationLocaleSummary {
  readonly locale: string;
  readonly label: string;
  readonly status: "ok" | "partial" | "failed" | "cancelled";
  readonly totalItems: number;
  readonly translatedCount: number;
  readonly failedChunks: number;
  readonly error: string | null;
  readonly qaScore: number | null;
  readonly overflowCount: number;
  readonly legibilityFailCount: number;
  readonly reflowApplied: boolean;
  readonly updatedBubbleCount: number;
  readonly resizedBubbleCount: number;
  readonly multiTailResnappedCount: number;
  readonly cancelled: boolean;
}

export interface EpisodeLocalizationProgress {
  readonly stage: "ocr" | "translate" | "reflow-qa";
  readonly locale?: string;
  readonly done: number;
  readonly total: number;
}

export interface EpisodeLocalizationTranslateRequest {
  readonly items: readonly DialogueBatchItem[];
  readonly targetLocale: string;
  readonly targetLocaleLabel: string;
  readonly sourceLocale: string;
  readonly sourceLocaleLabel: string;
  readonly glossary: string;
  readonly signal?: AbortSignal;
}

export type EpisodeLocalizationTranslateFn = (
  request: EpisodeLocalizationTranslateRequest,
) => Promise<{ ok: true; data: { translations: { id: string; text: string }[] } } | { ok: false; error: string }>;

export interface EpisodeLocalizationOcrRunner {
  readonly mode: EpisodeOcrLane;
  readonly targets: readonly { readonly pageId: string; readonly pageIndex: number; readonly elementId: string }[];
  readonly readTarget: (
    target: { pageId: string; pageIndex: number; elementId: string },
    signal?: AbortSignal,
  ) => Promise<
    | { ok: true; drafts: readonly OcrImportDraft[]; origin: Exclude<EpisodeSourceOrigin, "canvas"> }
    | { ok: false; error: string }
  >;
}

export interface EpisodeLocalizationBatchResult<P extends DialogueTranslatePageLike = DialogueTranslatePageLike> {
  readonly ok: boolean;
  readonly cancelled: boolean;
  readonly sourceLocale: string;
  readonly sourceLocaleLabel: string;
  readonly targetLocales: readonly string[];
  readonly sourceItems: readonly EpisodeLocalizationSourceItem[];
  readonly translationsByLocale: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly ocrIssues: readonly EpisodeLocalizationOcrIssue[];
  readonly localeSummaries: readonly EpisodeLocalizationLocaleSummary[];
  readonly pages: readonly P[];
  readonly pagesByLocale: Readonly<Record<string, readonly P[]>>;
  readonly createdAtIso: string;
}

export interface EpisodeLocalizationCompositeImageEntry {
  readonly pageId: string;
  readonly pageIndex: number;
  readonly format: "png" | "webp";
  readonly mimeType: "image/png" | "image/webp";
  readonly width: number;
  readonly height: number;
  readonly bytes: Uint8Array;
}

export interface EpisodeLocalizationExportBundle {
  readonly manifestJson: string;
  readonly pagesByLocaleJson: string;
  readonly csv: string;
  readonly xliffByLocale: Readonly<Record<string, string>>;
  readonly compositeImagesByLocale?: Readonly<Record<string, readonly EpisodeLocalizationCompositeImageEntry[]>>;
}

/** korean-ppocrv5-mobile-rec.onnx 사전(한글 11,504 · 영문 52 · 가나 0 · 한자 0)과 세로쓰기(비율 2.5) 건너뛰기 기준을 정직하게 반영. */
export function describeSourceOcrRouting(sourceLocale: string, verticalWriting: boolean): SourceOcrRoutingGuide {
  const code = sourceLocale.trim().toLowerCase();
  if (verticalWriting) {
    return {
      recommendedLane: "vision-server",
      canUseOnDeviceOnnx: false,
      requiresExternalConsent: true,
      reason: "온디바이스 OCR은 세로쓰기(높이/너비 2.5 이상) 글자 상자를 건너뛰어요. 동의 후 서버 비전 OCR을 쓰거나 직접 붙여 넣으세요.",
    };
  }
  if (code.startsWith("ja") || code.startsWith("zh")) {
    return {
      recommendedLane: "vision-server",
      canUseOnDeviceOnnx: false,
      requiresExternalConsent: true,
      reason: "온디바이스 OCR 사전에는 가나·한자가 없어요(0자). 동의 후 서버 비전 OCR을 쓰거나 텍스트를 붙여 넣으세요.",
    };
  }
  if (code.startsWith("ko") || code.startsWith("en")) {
    return {
      recommendedLane: "onnx",
      canUseOnDeviceOnnx: true,
      requiresExternalConsent: false,
      reason: "한국어·영어 가로쓰기는 기기 안에서 무료(₩0) 온디바이스 ONNX로 외부 전송 없이 읽을 수 있어요.",
    };
  }
  return {
    recommendedLane: "text-fallback",
    canUseOnDeviceOnnx: false,
    requiresExternalConsent: false,
    reason: "온디바이스 OCR 사전은 한글·영문만 지원해요. 캔버스 대사 또는 텍스트 붙여넣기를 이용해 주세요.",
  };
}

/** 리플로우 엔진 지원 로케일(ko|en|ja|es)만 반환하고, 그 외는 null로 정직하게 표기한다. */
export function toBubbleReflowLocale(locale: string): BubbleReflowLocale | null {
  const code = locale.trim().toLowerCase();
  if (code === "ko" || code.startsWith("ko-")) return "ko";
  if (code === "en" || code.startsWith("en-")) return "en";
  if (code === "ja" || code.startsWith("ja-")) return "ja";
  if (code === "es" || code.startsWith("es-")) return "es";
  return null;
}

function sourceLocaleDisplayLabel(sourceLocale: string): string {
  const trimmed = sourceLocale.trim();
  return !trimmed || trimmed === "ko" || trimmed === SOURCE_LOCALE ? "한국어" : localeLabel(trimmed);
}

/** 붙여넣기 원문 텍스트(줄 단위)를 페이지 1건의 OCR 초안 입력으로 바꾼다. */
export function buildPasteOcrPageInput(pageId: string, rawText: string): OcrPageInput {
  const blocks = normalizeOcrText(rawText)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((text, index) => ({ id: `paste-${index + 1}`, text }));
  return { pageId, blocks };
}

/** 캔버스 대사 · OCR 초안 · 붙여넣기 원문을 일괄 번역용 단일 목록으로 모은다. */
export function extractEpisodeLocalizationSources(input: {
  readonly pages: readonly DialogueTranslatePageLike[];
  readonly ocrDrafts?: readonly OcrImportDraft[];
  readonly pastedText?: string;
  readonly defaultPageId?: string;
  readonly includeCanvas?: boolean;
  readonly includeHidden?: boolean;
  readonly includeLocked?: boolean;
  readonly ocrOrigin?: Exclude<EpisodeSourceOrigin, "canvas">;
}): EpisodeLocalizationSourceItem[] {
  const items: EpisodeLocalizationSourceItem[] = [];
  const seenIds = new Set<string>();
  if (input.includeCanvas !== false) {
    for (const item of collectDialogueItems(input.pages)) {
      if ((!input.includeHidden && item.hidden) || (!input.includeLocked && item.locked) || !item.text.trim()) continue;
      seenIds.add(item.id);
      items.push({ id: item.id, pageId: item.pageId, pageIndex: item.pageIndex, text: item.text, elType: item.elType, origin: "canvas", canCommitToCanvas: true });
    }
  }
  const origin = input.ocrOrigin ?? "on-device-onnx";
  for (const draft of input.ocrDrafts ?? []) {
    const trimmed = draft.sourceText.trim();
    if (!trimmed || seenIds.has(draft.id)) continue;
    seenIds.add(draft.id);
    items.push({ id: draft.id, pageId: draft.pageId, pageIndex: draft.pageIndex, text: trimmed, elType: "bubble", origin, canCommitToCanvas: false });
  }
  if (input.pastedText?.trim()) {
    const pageId = input.defaultPageId ?? input.pages[0]?.id ?? "page-1";
    const pageIndex = Math.max(0, input.pages.findIndex((p) => p.id === pageId));
    for (const draft of buildOcrImportDrafts([buildPasteOcrPageInput(pageId, input.pastedText)]).drafts) {
      const id = seenIds.has(draft.id) ? `paste-${pageId}-${seenIds.size + 1}` : draft.id;
      seenIds.add(id);
      items.push({ id, pageId, pageIndex, text: draft.sourceText, elType: "bubble", origin: "ocr-paste", canCommitToCanvas: false });
    }
  }
  return items;
}

/** 다중 페이지 원문 추출 → 언어별 청크 번역 → 리플로우·꼬리 재스냅 → 현지화 QA 실행(부분 성공 보존). */
export async function runEpisodeLocalizationBatch<P extends DialogueTranslatePageLike>(input: {
  readonly pages: readonly P[];
  readonly sourceLocale: string;
  readonly targetLocales: readonly string[];
  readonly glossary?: string;
  readonly ocrDrafts?: readonly OcrImportDraft[];
  readonly ocrOrigin?: Exclude<EpisodeSourceOrigin, "canvas">;
  readonly pastedText?: string;
  readonly includeCanvas?: boolean;
  readonly verticalJapanese?: boolean;
  readonly resnapMultiTails?: boolean;
  readonly ocrRunner?: EpisodeLocalizationOcrRunner;
  readonly translateChunk: EpisodeLocalizationTranslateFn;
  readonly measurer: BubbleTextMeasurer;
  readonly webtoonTheme?: BubbleWebtoonTheme;
  readonly chunkOptions?: ChunkOptions;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: EpisodeLocalizationProgress) => void;
  readonly nowIso?: () => string;
}): Promise<EpisodeLocalizationBatchResult<P>> {
  const sourceLocale = input.sourceLocale.trim() || "ko";
  const srcLabel = sourceLocaleDisplayLabel(sourceLocale);
  const glossary = input.glossary ?? "";
  const glossaryRules = parseStudioTranslationMemoryGlossaryText(glossary);
  const verticalJapanese = input.verticalJapanese ?? true;
  const resnapMultiTails = input.resnapMultiTails ?? true;
  const targetLocales = [...new Set(input.targetLocales.map((l) => l.trim()).filter((l) => l !== "" && l !== sourceLocale && l !== SOURCE_LOCALE))];

  const ocrIssues: EpisodeLocalizationOcrIssue[] = [];
  const scannedDrafts: OcrImportDraft[] = [...(input.ocrDrafts ?? [])];
  let ocrOrigin: Exclude<EpisodeSourceOrigin, "canvas"> = input.ocrOrigin ?? "on-device-onnx";
  let cancelled = Boolean(input.signal?.aborted);

  if (input.ocrRunner && !cancelled) {
    const total = input.ocrRunner.targets.length;
    for (let index = 0; index < total; index += 1) {
      if (input.signal?.aborted) { cancelled = true; break; }
      const target = input.ocrRunner.targets[index]!;
      input.onProgress?.({ stage: "ocr", done: index, total });
      const outcome = await input.ocrRunner.readTarget(target, input.signal);
      if (input.signal?.aborted) { cancelled = true; break; }
      if (outcome.ok) { ocrOrigin = outcome.origin; scannedDrafts.push(...outcome.drafts); }
      else ocrIssues.push({ pageId: target.pageId, elementId: target.elementId, lane: input.ocrRunner.mode, error: outcome.error });
    }
    input.onProgress?.({ stage: "ocr", done: total, total });
  }

  const sourceItems = extractEpisodeLocalizationSources({
    pages: input.pages, ocrDrafts: scannedDrafts, pastedText: input.pastedText, includeCanvas: input.includeCanvas, ocrOrigin,
  });
  const sourceById = new Map(sourceItems.map((it) => [it.id, it]));
  const chunks = chunkDialogueItemsForTranslation(
    sourceItems.map((it) => ({ id: it.id, pageId: it.pageId, pageIndex: it.pageIndex, elType: it.elType, text: it.text, hidden: false, locked: false })),
    input.chunkOptions,
  );

  let mergedPages: readonly P[] = input.pages;
  const pagesByLocale: Record<string, readonly P[]> = {};
  const translationsByLocale: Record<string, Readonly<Record<string, string>>> = {};
  const localeSummaries: EpisodeLocalizationLocaleSummary[] = [];

  for (const locale of targetLocales) {
    const label = localeLabel(locale);
    if (input.signal?.aborted) {
      cancelled = true;
      localeSummaries.push({ locale, label, status: "cancelled", totalItems: sourceItems.length, translatedCount: 0, failedChunks: 0, error: "취소됨", qaScore: null, overflowCount: 0, legibilityFailCount: 0, reflowApplied: false, updatedBubbleCount: 0, resizedBubbleCount: 0, multiTailResnappedCount: 0, cancelled: true });
      continue;
    }

    const localeMap: Record<string, string> = {};
    const canvasResults: DialogueTranslationResultItem[] = [];
    let failedChunks = 0;
    let firstError: string | null = null;
    let localeCancelled = false;

    for (let i = 0; i < chunks.length; i += 1) {
      if (input.signal?.aborted) { cancelled = true; localeCancelled = true; break; }
      input.onProgress?.({ stage: "translate", locale, done: i, total: chunks.length });
      const res = await input.translateChunk({
        items: chunks[i]!, targetLocale: locale, targetLocaleLabel: label, sourceLocale, sourceLocaleLabel: srcLabel, glossary, signal: input.signal,
      });
      if (res.ok) {
        for (const row of res.data.translations) {
          const src = sourceById.get(row.id);
          if (!src) continue;
          localeMap[row.id] = row.text;
          if (src.canCommitToCanvas) canvasResults.push({ id: row.id, pageId: src.pageId, text: row.text });
        }
      } else {
        failedChunks += 1;
        if (firstError === null) firstError = res.error;
      }
      if (input.signal?.aborted) { cancelled = true; localeCancelled = true; break; }
    }
    input.onProgress?.({ stage: "translate", locale, done: chunks.length, total: chunks.length });
    translationsByLocale[locale] = localeMap;

    if (canvasResults.length > 0) mergedPages = applyDialogueTranslations(mergedPages, canvasResults, locale);

    let localePages: readonly P[] = switchDialogueLocale(mergedPages, locale);
    const reflowLocale = toBubbleReflowLocale(locale);
    let reflowApplied = false;
    let updatedBubbleCount = 0;
    let resizedBubbleCount = 0;
    let multiTailResnappedCount = 0;

    if (reflowLocale !== null && (resnapMultiTails || (reflowLocale === "ja" && verticalJapanese))) {
      input.onProgress?.({ stage: "reflow-qa", locale, done: 0, total: 2 });
      const reflowed = reflowAndSnapPagesForLocale(localePages, {
        locale: reflowLocale,
        jaTategaki: reflowLocale === "ja" && verticalJapanese,
        scope: "all",
      });
      localePages = reflowed.pages as readonly P[];
      reflowApplied = true;
      updatedBubbleCount = reflowed.updatedBubbleCount;
      resizedBubbleCount = reflowed.resizedBubbleCount;
      multiTailResnappedCount = reflowed.multiTailResnappedCount;
    }
    pagesByLocale[locale] = localePages;

    const translatedCount = Object.keys(localeMap).length;
    const qaReport = runStudioLocalizationQa(localePages, input.measurer, {
      targetLocale: locale,
      sourceLocale,
      sourceTextFor: (cueId) => sourceById.get(cueId)?.text,
      ...(input.webtoonTheme ? { theme: input.webtoonTheme } : {}),
      ...(glossaryRules.length > 0 ? { glossaryRules } : {}),
    });
    input.onProgress?.({ stage: "reflow-qa", locale, done: 2, total: 2 });

    const status: EpisodeLocalizationLocaleSummary["status"] = localeCancelled
      ? translatedCount > 0 ? "partial" : "cancelled"
      : failedChunks === 0 && translatedCount === sourceItems.length ? "ok"
      : translatedCount > 0 ? "partial" : sourceItems.length === 0 ? "ok" : "failed";

    localeSummaries.push({
      locale, label, status, totalItems: sourceItems.length, translatedCount, failedChunks,
      error: firstError ?? (localeCancelled ? "실행이 취소됐어요." : null),
      qaScore: qaReport.checkedCueCount > 0 ? qaReport.score.qualityScore : null,
      overflowCount: qaReport.overflow.counts.enlarge + qaReport.overflow.counts.human,
      legibilityFailCount: qaReport.legibilityFailCueCount,
      reflowApplied, updatedBubbleCount, resizedBubbleCount, multiTailResnappedCount,
      cancelled: localeCancelled,
    });
  }

  // 언어별 레이아웃은 유지하되 모든 언어의 최종 번역 맵을 동일하게 보존한다.
  const finalDialogueByPageId = new Map(mergedPages.map((page) => [page.id, page.dialogueI18n] as const));
  for (const [locale, localePages] of Object.entries(pagesByLocale)) {
    pagesByLocale[locale] = localePages.map((page) => {
      const dialogueI18n = finalDialogueByPageId.get(page.id);
      return dialogueI18n && dialogueI18n !== page.dialogueI18n ? { ...page, dialogueI18n } : page;
    });
  }

  return {
    ok: !cancelled && localeSummaries.every((s) => s.status !== "failed"),
    cancelled, sourceLocale, sourceLocaleLabel: srcLabel, targetLocales, sourceItems,
    translationsByLocale, ocrIssues, localeSummaries, pages: mergedPages, pagesByLocale,
    createdAtIso: (input.nowIso ?? (() => new Date().toISOString()))(),
  };
}

const escapeCsv = (value: string) => (/[",\r\n]/u.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
const escapeXml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");

/** 일괄 현지화 결과를 manifest JSON, 언어별 페이지 JSON, CSV, XLIFF 1.2 묶음으로 직렬화한다. */
export function buildEpisodeLocalizationExportBundle<P extends DialogueTranslatePageLike>(
  result: EpisodeLocalizationBatchResult<P>,
  options: {
    readonly includeUtf8Bom?: boolean;
    readonly originalName?: string;
    readonly compositeImagesByLocale?: Readonly<Record<string, readonly EpisodeLocalizationCompositeImageEntry[]>>;
  } = {},
): EpisodeLocalizationExportBundle {
  const compositeImageCount = options.compositeImagesByLocale
    ? Object.values(options.compositeImagesByLocale).reduce((sum, list) => sum + list.length, 0)
    : 0;
  const manifestJson = JSON.stringify(
    {
      schema: "toonstudio.episode-localization-bundle",
      version: 1,
      createdAt: result.createdAtIso,
      sourceLocale: result.sourceLocale,
      targetLocales: result.targetLocales,
      itemCount: result.sourceItems.length,
      ...(compositeImageCount > 0 ? { compositeImageCount } : {}),
      ocrIssues: result.ocrIssues,
      localeSummaries: result.localeSummaries,
    },
    null,
    2,
  );

  const pagesByLocaleJson = JSON.stringify(result.pagesByLocale, null, 2);
  const header = ["pageId", "pageIndex", "elementId", "type", "origin", result.sourceLocale, ...result.targetLocales];
  const csvRows = [header.map(escapeCsv).join(",")];
  for (const item of result.sourceItems) {
    csvRows.push([item.pageId, String(item.pageIndex + 1), item.id, item.elType, item.origin, item.text, ...result.targetLocales.map((l) => result.translationsByLocale[l]?.[item.id] ?? "")].map(escapeCsv).join(","));
  }
  const csvBody = csvRows.join("\r\n");
  const csv = options.includeUtf8Bom === false ? csvBody : `\uFEFF${csvBody}`;

  const original = escapeXml(options.originalName ?? "toonstudio-episode.json");
  const xliffByLocale: Record<string, string> = {};
  for (const locale of result.targetLocales) {
    const units = result.sourceItems.map((item) => {
      const targetText = result.translationsByLocale[locale]?.[item.id] ?? "";
      const meta = escapeXml(JSON.stringify({ pageId: item.pageId, pageIndex: item.pageIndex + 1, elementId: item.id, origin: item.origin }));
      return [
        `      <trans-unit id="${escapeXml(`${item.pageId}::${item.id}`)}" resname="${escapeXml(item.id)}">`,
        `        <source xml:space="preserve">${escapeXml(item.text)}</source>`,
        `        <target xml:space="preserve">${escapeXml(targetText)}</target>`,
        `        <note from="toonstudio-meta">${meta}</note>`,
        `      </trans-unit>`,
      ].join("\n");
    });
    xliffByLocale[locale] = [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">`,
      `  <file original="${original}" datatype="plaintext" source-language="${escapeXml(result.sourceLocale)}" target-language="${escapeXml(locale)}">`,
      `    <body>`, ...units, `    </body>`, `  </file>`, `</xliff>`,
    ].join("\n");
  }
  return {
    manifestJson,
    pagesByLocaleJson,
    csv,
    xliffByLocale,
    ...(options.compositeImagesByLocale ? { compositeImagesByLocale: options.compositeImagesByLocale } : {}),
  };
}

/** 동적 import("fflate")로만 압축 모듈을 불러와 내보내기 묶음을 ZIP 바이트로 만든다. */
export async function buildEpisodeLocalizationZipBytes(bundle: EpisodeLocalizationExportBundle): Promise<Uint8Array> {
  const { zipSync, strToU8 } = await import("fflate");
  const entries: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {
    "manifest.json": strToU8(bundle.manifestJson),
    "pages-by-locale.json": strToU8(bundle.pagesByLocaleJson),
    "translations.csv": strToU8(bundle.csv),
  };
  for (const [locale, xml] of Object.entries(bundle.xliffByLocale)) {
    const safeLocale = locale.replace(/[^A-Za-z0-9_-]+/gu, "_").slice(0, 48) || "locale";
    entries[`xliff/${safeLocale}.xlf`] = strToU8(xml);
  }
  if (bundle.compositeImagesByLocale) {
    for (const [locale, images] of Object.entries(bundle.compositeImagesByLocale)) {
      const safeLocale = locale.replace(/[^A-Za-z0-9_-]+/gu, "_").slice(0, 48) || "locale";
      images.forEach((img, index) => {
        const pageNum = String(
          Number.isInteger(img.pageIndex) && img.pageIndex >= 0 ? img.pageIndex + 1 : index + 1,
        ).padStart(2, "0");
        const ext = img.format === "webp" ? "webp" : "png";
        // PNG/WebP는 이미 압축된 포맷이므로 STORE(level: 0)로 묶어 불필요한 CPU 비용을 막는다.
        entries[`images/${safeLocale}/page-${pageNum}.${ext}`] = [img.bytes, { level: 0 }];
      });
    }
  }
  return zipSync(entries, { level: 6 });
}
