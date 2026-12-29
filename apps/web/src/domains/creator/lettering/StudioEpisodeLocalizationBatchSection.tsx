/**
 * 회차 일괄 현지화 섹션(지연 로드 전용).
 *
 * 3단 원문 경로(온디바이스 ONNX / 서버 비전 OCR[동의 필수] / 캔버스 대사·붙여넣기 폴백),
 * 구워진 말풍선·효과음 자동 클리닝 및 식자 승격(원본 백업·1클릭 복원), 역세계관 용어집 자동 바인딩,
 * 원자적 로케일 반영, 다국어 완성본 이미지 합성 렌더 및 JSON/CSV/XLIFF/ZIP 내보내기를 제공한다.
 */
import { BookMarked, Download, FileArchive, ImageDown, Loader2, Play, RotateCcw, ScanLine, Square } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import type { PageState } from "../project/page-state";
import { STUDIO_FOCUS_RING, STUDIO_TOUCH_TARGET } from "../studio-panel-ui";

import {
  cleanBakedPagesAndPromoteOcrBubbles,
  hasOriginalBakedBackups,
  restoreOriginalBakedPages,
  type BakedLocalizationCleanerDeps,
  type BakedPageOcrSource,
} from "./studio-baked-localization-cleaner";
import type { BubbleTextMeasurer, BubbleWebtoonTheme } from "./studio-bubble-text-fit";
import { collectDialogueItems } from "./studio-dialogue-batch";
import {
  applyDialogueTranslations,
  DIALOGUE_LOCALE_PRESETS,
  switchDialogueLocale,
  type DialogueTranslationResultItem,
} from "./studio-dialogue-locales";
import { buildOcrImportDrafts, type OcrImportDraft } from "./studio-dialogue-ocr-import";
import { listAllPagesStudioDialogueOcrCandidates } from "./studio-dialogue-ocr-store";
import { localeLabel } from "./studio-dialogue-translate";
import {
  buildEpisodeLocalizationExportBundle,
  buildEpisodeLocalizationZipBytes,
  describeSourceOcrRouting,
  runEpisodeLocalizationBatch,
  type EpisodeLocalizationBatchResult,
  type EpisodeLocalizationProgress,
  type EpisodeLocalizationTranslateFn,
  type EpisodeSourceOrigin,
} from "./studio-episode-localization-batch";
import type { RenderLocalizedEpisodeCompositeImagesDeps } from "./studio-episode-localization-composite-render";
import { bindReverseWorldviewToGlossary } from "./studio-worldview-glossary-binding";

import { cx } from "@/shared/lib/cx";

const SOURCE_LOCALE_OPTIONS = [
  { code: "ko", label: "한국어" },
  { code: "en", label: "영어" },
  { code: "ja", label: "일본어" },
  { code: "zh-Hans", label: "중국어(간체)" },
  { code: "zh-Hant", label: "중국어(번체)" },
] as const;

const btnClass = (variant: "primary" | "secondary") =>
  cx(
    "inline-flex items-center justify-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors [word-break:keep-all] disabled:cursor-not-allowed disabled:opacity-45",
    variant === "primary"
      ? "border-accent bg-accent text-on-accent hover:opacity-90"
      : "border-line bg-card text-fg-2 hover:bg-raised",
    STUDIO_FOCUS_RING,
    STUDIO_TOUCH_TARGET,
  );

function triggerBlobDownload(blob: Blob, filename: string): boolean {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return false;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  if (typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url);
  return true;
}

function statusLabel(status: "ok" | "partial" | "failed" | "cancelled"): string {
  return status === "ok" ? "완료" : status === "partial" ? "부분 완료" : status === "failed" ? "실패" : "취소됨";
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export interface StudioEpisodeLocalizationBatchSectionProps {
  readonly pages: readonly PageState[];
  readonly configured: boolean;
  readonly activeLocale: string;
  readonly glossary: string;
  readonly onGlossaryChange?: (value: string) => void;
  readonly webtoonTheme?: BubbleWebtoonTheme;
  readonly measurer: BubbleTextMeasurer;
  readonly masterEditMode?: boolean;
  readonly onCommitPages?: (pages: PageState[]) => boolean;
  readonly onSwitchLocale?: (locale: string, base?: readonly PageState[]) => boolean | void;
  readonly translateChunk?: EpisodeLocalizationTranslateFn;
  readonly cleanerDeps?: BakedLocalizationCleanerDeps;
  readonly compositeRenderDeps?: RenderLocalizedEpisodeCompositeImagesDeps;
}

export function StudioEpisodeLocalizationBatchSection({
  pages,
  configured,
  glossary,
  onGlossaryChange,
  webtoonTheme,
  measurer,
  masterEditMode = false,
  onCommitPages,
  onSwitchLocale,
  translateChunk,
  cleanerDeps,
  compositeRenderDeps,
}: StudioEpisodeLocalizationBatchSectionProps) {
  const sourceSelectId = useId();
  const imageSelectId = useId();
  const pasteAreaId = useId();
  const xliffHintId = useId();
  const [sourceLocale, setSourceLocale] = useState("ko");
  const [verticalWriting, setVerticalWriting] = useState(false);
  const [targetLocales, setTargetLocales] = useState<string[]>(["en", "ja", "es"]);
  const [verticalJapanese, setVerticalJapanese] = useState(true);
  const [resnapMultiTails, setResnapMultiTails] = useState(true);
  const [visionConsent, setVisionConsent] = useState(false);
  const [autoCleanBaked, setAutoCleanBaked] = useState(false);
  const [bakedRightsConfirmed, setBakedRightsConfirmed] = useState(false);
  const [pastedText, setPastedText] = useState("");
  const [ocrDrafts, setOcrDrafts] = useState<readonly OcrImportDraft[]>([]);
  const [ocrSourcesByPageId, setOcrSourcesByPageId] = useState<Readonly<Record<string, BakedPageOcrSource>>>({});
  const [ocrOrigin, setOcrOrigin] = useState<Exclude<EpisodeSourceOrigin, "canvas">>("on-device-onnx");
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrNotice, setOcrNotice] = useState<string | null>(null);
  const [boundGlossaryOverride, setBoundGlossaryOverride] = useState<string | null>(null);
  const [glossaryNotice, setGlossaryNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [renderBusy, setRenderBusy] = useState(false);
  const [progress, setProgress] = useState<EpisodeLocalizationProgress | null>(null);
  const [result, setResult] = useState<EpisodeLocalizationBatchResult<PageState> | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const resultBasePages = useRef<readonly PageState[] | null>(null);

  const [prevGlossaryProp, setPrevGlossaryProp] = useState(glossary);
  if (prevGlossaryProp !== glossary) {
    setPrevGlossaryProp(glossary);
    if (boundGlossaryOverride !== null) setBoundGlossaryOverride(null);
  }
  const effectiveGlossary = boundGlossaryOverride ?? glossary;

  const routing = useMemo(() => describeSourceOcrRouting(sourceLocale, verticalWriting), [sourceLocale, verticalWriting]);
  const canvasCount = useMemo(
    () => collectDialogueItems(pages).filter((it) => !it.hidden && !it.locked && it.text.trim()).length,
    [pages],
  );
  const imageCandidates = useMemo(() => listAllPagesStudioDialogueOcrCandidates(pages, masterEditMode), [pages, masterEditMode]);
  const hasBackups = useMemo(() => hasOriginalBakedBackups(pages), [pages]);
  const hasBakedSources = Object.keys(ocrSourcesByPageId).length > 0;
  const [selectedElementId, setSelectedElementId] = useState<string>("");
  const effectiveElementId = imageCandidates.some((c) => c.elementId === selectedElementId)
    ? selectedElementId
    : (imageCandidates.find((c) => c.reason === null) ?? imageCandidates[0])?.elementId ?? "";
  const effectiveImageSrc = useMemo(() => {
    if (!effectiveElementId) return "";
    for (const page of pages) {
      const match = page.elements.find((el) => el.id === effectiveElementId && el.type === "image");
      if (match && match.type === "image") return match.src;
    }
    return "";
  }, [effectiveElementId, pages]);

  const visionConsentKey = `${sourceLocale}\0${effectiveElementId}\0${effectiveImageSrc}`;
  const [prevVisionConsentKey, setPrevVisionConsentKey] = useState(visionConsentKey);
  if (prevVisionConsentKey !== visionConsentKey) {
    setPrevVisionConsentKey(visionConsentKey);
    if (visionConsent) setVisionConsent(false);
  }
  const rightsScopeKey = `${effectiveElementId}\0${effectiveImageSrc}`;
  const [prevRightsScopeKey, setPrevRightsScopeKey] = useState(rightsScopeKey);
  if (prevRightsScopeKey !== rightsScopeKey) {
    setPrevRightsScopeKey(rightsScopeKey);
    if (bakedRightsConfirmed) setBakedRightsConfirmed(false);
  }

  const effectiveTargets = useMemo(
    () => targetLocales.filter((code) => code !== sourceLocale),
    [sourceLocale, targetLocales],
  );
  const hasAnySource = canvasCount > 0 || ocrDrafts.length > 0 || pastedText.trim().length > 0;
  const bakedCleanBlocked = autoCleanBaked && hasBakedSources && !bakedRightsConfirmed;
  const canRun =
    !busy && !ocrBusy && !renderBusy && !bakedCleanBlocked && effectiveTargets.length > 0 && hasAnySource && (configured || translateChunk !== undefined);
  const bundle = useMemo(() => (result ? buildEpisodeLocalizationExportBundle(result) : null), [result]);
  const xliffEntries = useMemo(() => (bundle ? Object.entries(bundle.xliffByLocale) : []), [bundle]);
  const xliffFirstLocale = xliffEntries[0]?.[0] ?? null;
  const hasMultipleXliff = xliffEntries.length > 1;

  useEffect(() => () => { abortRef.current?.abort(); }, []);

  const toggleTarget = (code: string) => {
    setTargetLocales((prev) => (prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]));
  };

  const handleBindWorldviewGlossary = () => {
    const bound = bindReverseWorldviewToGlossary({ currentGlossary: effectiveGlossary });
    if (!bound.ok) {
      setGlossaryNotice("저장된 역세계관 분석 결과가 아직 없어요. 스토리월드 역분석을 먼저 실행해 주세요.");
      return;
    }
    if (bound.reason === "no_changes") {
      setGlossaryNotice("이미 역세계관 용어와 말투 메모가 모두 반영돼 있어요.");
      return;
    }
    setBoundGlossaryOverride(bound.glossaryText);
    onGlossaryChange?.(bound.glossaryText);
    setGlossaryNotice(`역세계관 용어 ${bound.addedRuleCount}건·말투 메모 ${bound.addedMemoCount}건을 일괄 번역 용어집에 바인딩했어요.`);
  };

  const handleOnnxScan = async () => {
    if (!effectiveElementId || !routing.canUseOnDeviceOnnx) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setOcrBusy(true);
    setOcrNotice(null);
    try {
      const { scanStudioDialogueOcrSource } = await import("./studio-dialogue-ocr-actions");
      const scan = await scanStudioDialogueOcrSource({
        pages,
        sourceElementId: effectiveElementId,
        masterEditMode,
        signal: controller.signal,
      });
      setOcrDrafts(scan.drafts);
      setOcrSourcesByPageId({ [scan.pageId]: { kind: "onnx", sources: scan.sources, drafts: scan.drafts } });
      setOcrOrigin("on-device-onnx");
      setOcrNotice(`온디바이스 OCR로 ${scan.drafts.length}개 대사를 읽었어요(세로쓰기 ${scan.summary.skippedVertical}곳 건너뜀).`);
    } catch (error) {
      setOcrNotice(
        error instanceof Error && error.name === "AbortError"
          ? "OCR 읽기를 취소했어요."
          : "온디바이스 OCR을 실행하지 못했어요. 붙여넣기를 이용해 주세요.",
      );
    } finally {
      abortRef.current = null;
      setOcrBusy(false);
    }
  };

  const handleVisionScan = async () => {
    if (!effectiveElementId || !visionConsent) return;
    const pageIndex = pages.findIndex((p) => p.elements.some((el) => el.id === effectiveElementId));
    const page = pages[pageIndex];
    const element = page?.elements.find((el) => el.id === effectiveElementId);
    if (!page || !element || element.type !== "image") {
      setOcrNotice("읽을 이미지 레이어를 찾지 못했어요.");
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setOcrBusy(true);
    setOcrNotice(null);
    try {
      const { recognizeDialogueImageWithVisionOcr, toOcrTextBlocksFromVisionOcr } = await import("./studio-dialogue-vision-ocr");
      const vision = await recognizeDialogueImageWithVisionOcr({
        dataUrl: element.src,
        sourceLocale,
        verticalWriting,
        consentGranted: visionConsent,
        signal: controller.signal,
      });
      if (!vision.ok) {
        setOcrNotice(vision.error);
        return;
      }
      const remappedBlocks = toOcrTextBlocksFromVisionOcr(vision.blocks, {
        x: element.x,
        y: element.y,
        width: element.width,
        height: element.height,
      }).map((block, originalIndex) => ({
        ...block,
        id: `${element.id}-vision-${originalIndex + 1}`,
      }));
      const built = buildOcrImportDrafts([{ pageId: page.id, blocks: remappedBlocks }]);
      setOcrDrafts(built.drafts.map((d) => ({ ...d, pageIndex })));
      setOcrSourcesByPageId({
        [page.id]: {
          kind: "vision",
          sourceElementId: element.id,
          sourceSrc: element.src,
          blocks: vision.blocks,
        },
      });
      setOcrOrigin("vision-server");
      setOcrNotice(`서버 비전 OCR로 ${built.drafts.length}개 대사를 읽었어요. 아래 실행으로 번역할 수 있어요.`);
    } catch {
      setOcrNotice("서버 비전 OCR 호출에 실패했어요. 자동 재시도하지 않아요.");
    } finally {
      abortRef.current = null;
      setOcrBusy(false);
    }
  };

  const handleRestoreOriginals = () => {
    if (!onCommitPages || !hasBackups || busy || ocrBusy || renderBusy) return;
    const restored = restoreOriginalBakedPages(pages);
    if (restored === pages) return;
    if (onCommitPages(restored as PageState[])) {
      resultBasePages.current = null;
      setNotice("백업 레이어에서 원본 이미지를 복원했어요.");
    } else {
      setNotice("지금은 원본 이미지를 복원할 수 없어요(잠금 또는 저장 중).");
    }
  };

  const resolveDefaultTranslateChunk = (): EpisodeLocalizationTranslateFn => async (req) => {
    const [{ translateDialogueBatch, isStudioAiConfigured }, { loadStudioAiSessionSettings }] = await Promise.all([
      import("../ai/studio-ai-client-lazy"),
      import("../ai/studio-ai-settings"),
    ]);
    const settings = loadStudioAiSessionSettings(
      typeof window === "undefined" ? null : window.sessionStorage,
      typeof window === "undefined" ? null : window.localStorage,
    );
    const transport = isStudioAiConfigured(settings) ? { mode: "byok" as const, signal: req.signal } : { mode: "server" as const, signal: req.signal };
    const res = await translateDialogueBatch(
      settings,
      req.items.map((item) => ({ id: item.id, text: item.text })),
      req.targetLocaleLabel,
      req.glossary,
      transport,
      req.sourceLocaleLabel,
    );
    return res.ok ? { ok: true, data: { translations: res.data.translations } } : { ok: false, error: res.error };
  };

  const handleRunBatch = async () => {
    if (!canRun) return;
    const controller = new AbortController();
    abortRef.current = controller;
    resultBasePages.current = null;
    setBusy(true);
    setNotice(null);
    setProgress(null);
    try {
      let workingPages: readonly PageState[] = pages;
      let batchOcrDrafts: readonly OcrImportDraft[] = ocrDrafts;
      let promotedNote = "";

      if (autoCleanBaked && hasBakedSources) {
        const cleaned = await cleanBakedPagesAndPromoteOcrBubbles(
          {
            pages,
            ocrSourcesByPageId,
            rightsConfirmed: bakedRightsConfirmed,
            preserveOriginalBackup: true,
            masterEditMode,
            signal: controller.signal,
          },
          cleanerDeps,
        );
        workingPages = cleaned.pages;
        if (cleaned.promotedBubbleCount > 0) {
          batchOcrDrafts = [];
          promotedNote = ` (이미지 ${cleaned.cleanedImageCount}장 클리닝·말풍선 ${cleaned.promotedBubbleCount}개 승격)`;
        }
      }

      const outcome = await runEpisodeLocalizationBatch({
        pages: workingPages,
        sourceLocale,
        targetLocales: effectiveTargets,
        glossary: effectiveGlossary,
        ocrDrafts: batchOcrDrafts,
        ocrOrigin,
        pastedText,
        verticalJapanese,
        resnapMultiTails,
        translateChunk: translateChunk ?? resolveDefaultTranslateChunk(),
        measurer,
        webtoonTheme,
        signal: controller.signal,
        onProgress: setProgress,
      });
      if (outcome.localeSummaries.some((summary) => summary.translatedCount > 0)) {
        resultBasePages.current = pages;
      }
      setResult(outcome);
      if (outcome.cancelled) setNotice("실행을 취소했어요. 이미 끝난 청크·언어 결과는 유지돼요.");
      else if (outcome.ok) setNotice(`${outcome.localeSummaries.length}개 언어 일괄 현지화가 끝났어요${promotedNote}.`);
      else setNotice("일부 언어에서 오류가 생겼어요. 완료된 언어는 그대로 반영하거나 내려받을 수 있어요.");
    } catch (error) {
      setNotice(
        error instanceof Error && error.message
          ? error.message
          : "일괄 현지화 실행 중 오류가 생겼어요. 다시 시도해 주세요.",
      );
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  const handleCommitAll = () => {
    if (!result || !onCommitPages) return;
    if (busy || resultBasePages.current !== pages) {
      setNotice("현재 원고 기준으로 다시 현지화를 실행해 주세요. 이전 결과는 내보낼 수 있어요.");
      return;
    }
    const committed = onCommitPages(result.pages as PageState[]);
    if (committed) resultBasePages.current = result.pages;
    const nonCanvas = result.sourceItems.filter((it) => !it.canCommitToCanvas).length;
    setNotice(
      committed
        ? nonCanvas > 0
          ? `캔버스 대사를 반영했어요. OCR·붙여넣기 ${nonCanvas}건은 CSV/XLIFF/ZIP으로 내려받아 검수해 주세요.`
          : "전체 번역 결과를 캔버스에 반영했어요."
        : "지금은 캔버스에 반영할 수 없어요(잠금 또는 저장 중).",
    );
  };

  const handleCommitLocale = (locale: string) => {
    if (!result || !onCommitPages) return;
    if (busy || resultBasePages.current !== pages) {
      setNotice("현재 원고 기준으로 다시 현지화를 실행해 주세요. 이전 결과는 내보낼 수 있어요.");
      return;
    }
    const baseLocalePages = result.pagesByLocale[locale];
    if (!baseLocalePages) return;
    const localeTranslations = result.translationsByLocale[locale] ?? {};
    const translationItems: DialogueTranslationResultItem[] = result.sourceItems
      .filter((item) => item.canCommitToCanvas && localeTranslations[item.id] !== undefined)
      .map((item) => ({ id: item.id, pageId: item.pageId, text: localeTranslations[item.id]! }));
    // 동일 파생 페이지 배열에 번역 병합과 로케일 전환을 순차 적용한 뒤 호스트 switchToDialogueLocale에 넘겨 커밋과 활성 로케일을 1회로 갱신한다.
    const withTranslations = applyDialogueTranslations(baseLocalePages, translationItems, locale);
    const finalPages = switchDialogueLocale(withTranslations, locale) as PageState[];
    const switched = onSwitchLocale?.(locale, finalPages);
    const committed = typeof switched === "boolean" ? switched : onCommitPages(finalPages);
    if (committed) {
      resultBasePages.current = finalPages;
      setNotice(`${localeLabel(locale)} 레이아웃과 번역을 캔버스에 한 번에 반영했어요.`);
    } else {
      setNotice("지금은 캔버스에 반영할 수 없어요(잠금 또는 저장 중).");
    }
  };

  const handleDownload = async (kind: "json" | "csv" | "xliff" | "zip") => {
    if (!bundle) return;
    if (kind === "json") return void triggerBlobDownload(new Blob([bundle.manifestJson], { type: "application/json;charset=utf-8" }), "localization-manifest.json");
    if (kind === "csv") return void triggerBlobDownload(new Blob([bundle.csv], { type: "text/csv;charset=utf-8" }), "localization-translations.csv");
    if (kind === "xliff") {
      const first = Object.entries(bundle.xliffByLocale)[0];
      if (first) triggerBlobDownload(new Blob([first[1]], { type: "application/xliff+xml;charset=utf-8" }), `localization-${first[0]}.xlf`);
      return;
    }
    const zipBytes = await buildEpisodeLocalizationZipBytes(bundle);
    triggerBlobDownload(new Blob([toArrayBuffer(zipBytes)], { type: "application/zip" }), "localization-bundle.zip");
  };

  const handleDownloadCompositeImages = async () => {
    if (!result || renderBusy || busy) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRenderBusy(true);
    setNotice(null);
    try {
      const { renderLocalizedEpisodeCompositeImages } = await import("./studio-episode-localization-composite-render");
      const rendered = await renderLocalizedEpisodeCompositeImages(
        {
          pagesByLocale: result.pagesByLocale,
          format: "png",
          webtoonTheme,
          signal: controller.signal,
        },
        compositeRenderDeps,
      );
      const bundleWithImages = buildEpisodeLocalizationExportBundle(result, {
        compositeImagesByLocale: rendered.imagesByLocale,
      });
      const zipBytes = await buildEpisodeLocalizationZipBytes(bundleWithImages);
      triggerBlobDownload(new Blob([toArrayBuffer(zipBytes)], { type: "application/zip" }), "localization-composite-images.zip");
      setNotice(`다국어 완성본 이미지 ${rendered.totalRendered}장을 ZIP으로 내려받았어요.`);
    } catch (error) {
      setNotice(
        error instanceof Error && error.name === "AbortError"
          ? "완성본 이미지 렌더를 취소했어요."
          : error instanceof Error && error.message
            ? error.message
            : "다국어 완성본 이미지를 만들지 못했어요.",
      );
    } finally {
      abortRef.current = null;
      setRenderBusy(false);
    }
  };

  return (
    <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3 py-2.5 [word-break:keep-all]">
      <div className="space-y-1.5 rounded-lg border border-line bg-card p-2.5 text-xs">
        <p className="font-semibold text-fg">원문 읽기 경로 (3단)</p>
        <ul className="space-y-1 text-fg-2">
          <li>1. 한국어·영어 가로쓰기 → 온디바이스 ONNX (₩0, 외부 전송 없음 · 가나/한자 0자, 세로 비율 2.5 이상 건너뜀)</li>
          <li>2. 일본어·중국어·세로쓰기 → 서버 비전 OCR (≤1024px 축소 전송, 아래 동의 필수)</li>
          <li>3. 캔버스 대사 ({canvasCount}건) 또는 직접 붙여넣기 (OCR 없이 즉시 실행)</li>
        </ul>
      </div>

      <div className="space-y-1.5">
        <label htmlFor={sourceSelectId} className="block text-xs font-medium text-fg-2">원문 언어</label>
        <select
          id={sourceSelectId}
          value={sourceLocale}
          onChange={(e) => setSourceLocale(e.target.value)}
          className={cx("min-h-11 w-full rounded-lg border border-line bg-card px-2 text-xs text-fg", STUDIO_FOCUS_RING)}
        >
          {SOURCE_LOCALE_OPTIONS.map((opt) => <option key={opt.code} value={opt.code}>{opt.label}</option>)}
        </select>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-fg-2">
          <input type="checkbox" checked={verticalWriting} onChange={(e) => setVerticalWriting(e.target.checked)} className="size-4 accent-accent" />
          세로쓰기 원문이에요
        </label>
        <p role="note" className="rounded-lg border border-line/70 bg-panel px-2.5 py-2 text-xs leading-relaxed text-fg-2">{routing.reason}</p>
      </div>

      {imageCandidates.length > 0 || hasBackups ? (
        <div className="space-y-1.5 rounded-lg border border-line bg-card p-2.5">
          {imageCandidates.length > 0 ? (
            <>
              <label htmlFor={imageSelectId} className="block text-xs font-medium text-fg-2">OCR 대상 이미지</label>
              <select
                id={imageSelectId}
                value={effectiveElementId}
                onChange={(e) => setSelectedElementId(e.target.value)}
                className={cx("min-h-11 w-full rounded-lg border border-line bg-panel px-2 text-xs text-fg", STUDIO_FOCUS_RING)}
              >
                {imageCandidates.map((cand) => (
                  <option key={cand.elementId} value={cand.elementId}>
                    {cand.pageIndex + 1}페이지 · {cand.name ?? `그림 ${cand.ordinal}`}{cand.reason ? " (제한됨)" : ""}
                  </option>
                ))}
              </select>
              {routing.recommendedLane === "vision-server" ? (
                <>
                  <label className="flex min-h-11 cursor-pointer items-start gap-2 pt-1 text-xs leading-relaxed text-fg-2">
                    <input type="checkbox" checked={visionConsent} onChange={(e) => setVisionConsent(e.target.checked)} className="mt-1 size-4 shrink-0 accent-accent" />
                    외부 서버 전송에 동의해요(선택 이미지를 최대 1024px로 줄여 /studio-ai/messages로 전송해요).
                  </label>
                  <button type="button" onClick={() => void handleVisionScan()} disabled={!visionConsent || ocrBusy || busy} className={cx(btnClass("secondary"), "w-full")}>
                    {ocrBusy ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <ScanLine size={13} aria-hidden />}
                    서버 비전 OCR로 읽기
                  </button>
                </>
              ) : routing.canUseOnDeviceOnnx ? (
                <button type="button" onClick={() => void handleOnnxScan()} disabled={!effectiveElementId || ocrBusy || busy} className={cx(btnClass("secondary"), "w-full")}>
                  {ocrBusy ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <ScanLine size={13} aria-hidden />}
                  온디바이스 OCR로 읽기 (₩0)
                </button>
              ) : null}
              <label className="flex min-h-11 cursor-pointer items-start gap-2 pt-1 text-xs leading-relaxed text-fg-2">
                <input type="checkbox" checked={autoCleanBaked} onChange={(e) => setAutoCleanBaked(e.target.checked)} className="mt-1 size-4 shrink-0 accent-accent" />
                구워진 말풍선/효과음 자동 클리닝 + 식자 승격
              </label>
              {autoCleanBaked ? (
                <>
                  <label className="flex min-h-11 cursor-pointer items-start gap-2 text-xs leading-relaxed text-fg-2">
                    <input type="checkbox" checked={bakedRightsConfirmed} onChange={(e) => setBakedRightsConfirmed(e.target.checked)} className="mt-1 size-4 shrink-0 accent-accent" />
                    원본 이미지 편집 권리를 확인했어요(원본은 숨김 백업 레이어로 보존돼요).
                  </label>
                  {bakedCleanBlocked ? (
                    <p role="note" className="text-xs leading-relaxed text-warn">
                      구워진 이미지 클리닝을 실행하려면 위 권리 확인에 체크해 주세요.
                    </p>
                  ) : null}
                </>
              ) : null}
            </>
          ) : null}
          {hasBackups && onCommitPages ? (
            <button type="button" onClick={handleRestoreOriginals} disabled={busy || ocrBusy || renderBusy} className={cx(btnClass("secondary"), "w-full")}>
              <RotateCcw size={13} aria-hidden />
              원본 이미지 복원
            </button>
          ) : null}
          {ocrNotice ? <p role="status" className="text-xs leading-relaxed text-fg-2">{ocrNotice}</p> : null}
        </div>
      ) : null}

      <div className="space-y-1">
        <label htmlFor={pasteAreaId} className="block text-xs font-medium text-fg-2">직접 붙여넣기 폴백 (줄마다 대사 1건)</label>
        <textarea
          id={pasteAreaId}
          rows={2}
          value={pastedText}
          onChange={(e) => setPastedText(e.target.value)}
          placeholder="OCR이 안 될 때 대사를 한 줄씩 붙여 넣으세요."
          className={cx("w-full resize-y rounded-lg border border-line bg-card p-2 text-xs text-fg placeholder:text-fg-3", STUDIO_FOCUS_RING)}
        />
      </div>

      <div className="space-y-1">
        <button type="button" onClick={handleBindWorldviewGlossary} disabled={busy || ocrBusy || renderBusy} className={cx(btnClass("secondary"), "w-full")}>
          <BookMarked size={13} aria-hidden />
          역세계관 용어집 자동 바인딩
        </button>
        {glossaryNotice ? <p role="status" aria-live="polite" className="text-xs leading-relaxed text-fg-2">{glossaryNotice}</p> : null}
      </div>

      <fieldset className="space-y-1">
        <legend className="text-xs font-medium text-fg-2">대상 언어</legend>
        <div className="grid grid-cols-2 gap-1">
          {DIALOGUE_LOCALE_PRESETS.filter((p) => p.code !== sourceLocale).map((preset) => (
            <label key={preset.code} className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-card px-2 text-xs text-fg-2">
              <input type="checkbox" checked={targetLocales.includes(preset.code)} onChange={() => toggleTarget(preset.code)} className="size-4 accent-accent" />
              <span>{preset.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-1">
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-fg-2">
          <input type="checkbox" checked={verticalJapanese} onChange={(e) => setVerticalJapanese(e.target.checked)} className="size-4 accent-accent" />
          일본어 세로쓰기(vertical-rl) 리플로우
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-fg-2">
          <input type="checkbox" checked={resnapMultiTails} onChange={(e) => setResnapMultiTails(e.target.checked)} className="size-4 accent-accent" />
          다중 화자 꼬리 자동 재스냅
        </label>
      </div>

      <div className="flex gap-1.5">
        <button type="button" onClick={() => void handleRunBatch()} disabled={!canRun} className={cx(btnClass("primary"), "flex-1")}>
          {busy ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Play size={13} aria-hidden />}
          일괄 현지화 실행
        </button>
        {busy || ocrBusy || renderBusy ? (
          <button type="button" onClick={() => abortRef.current?.abort()} className={btnClass("secondary")} aria-label="실행 취소">
            <Square size={12} aria-hidden />
            취소
          </button>
        ) : null}
      </div>

      {busy && progress ? (
        <p role="status" aria-live="polite" className="text-xs text-fg-2">
          {progress.stage === "ocr" ? "OCR 읽는 중" : progress.stage === "translate" ? `${progress.locale ? localeLabel(progress.locale) : ""} 번역 중` : `${progress.locale ? localeLabel(progress.locale) : ""} 리플로우·QA 중`} · {progress.done}/{progress.total}
        </p>
      ) : null}
      {notice ? <p role="status" aria-live="polite" className="text-xs leading-relaxed text-fg-2">{notice}</p> : null}

      {result ? (
        <div className="space-y-2 border-t border-line pt-2.5">
          <ul className="space-y-1.5" aria-label="언어별 현지화 QA 요약">
            {result.localeSummaries.map((sum) => (
              <li key={sum.locale} className="space-y-1 rounded-lg border border-line bg-card p-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-fg">{sum.label} · {statusLabel(sum.status)}</span>
                  <span className="text-fg-2">{sum.translatedCount}/{sum.totalItems}</span>
                </div>
                <p className="text-fg-2">
                  QA {sum.qaScore === null ? "미측정" : `${sum.qaScore.toFixed(1)}점`} · 넘침 {sum.overflowCount}건
                  {sum.reflowApplied ? ` · 리플로우 ${sum.updatedBubbleCount}건(꼬리 ${sum.multiTailResnappedCount}건)` : " · 리플로우 미지원 언어"}
                </p>
                {sum.error ? <p className="text-warn">{sum.error}</p> : null}
                {onCommitPages && sum.translatedCount > 0 ? (
                  <button type="button" onClick={() => handleCommitLocale(sum.locale)} className={cx(btnClass("secondary"), "w-full")}>
                    {sum.label} 캔버스 반영
                  </button>
                ) : null}
              </li>
            ))}
          </ul>

          {onCommitPages ? (
            <button type="button" onClick={handleCommitAll} className={cx(btnClass("primary"), "w-full")}>
              전체 번역 캔버스에 반영
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void handleDownloadCompositeImages()}
            disabled={renderBusy || busy}
            className={cx(btnClass("secondary"), "w-full")}
          >
            {renderBusy ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <ImageDown size={13} aria-hidden />}
            다국어 완성본 이미지 렌더·내려받기
          </button>

          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" onClick={() => void handleDownload("json")} className={btnClass("secondary")}><Download size={12} aria-hidden />JSON</button>
            <button type="button" onClick={() => void handleDownload("csv")} className={btnClass("secondary")}><Download size={12} aria-hidden />CSV</button>
            <button
              type="button"
              onClick={() => void handleDownload("xliff")}
              disabled={xliffEntries.length === 0}
              aria-describedby={hasMultipleXliff ? xliffHintId : undefined}
              className={btnClass("secondary")}
            >
              <Download size={12} aria-hidden />
              {hasMultipleXliff ? "첫 언어 XLIFF" : "XLIFF"}
            </button>
            <button type="button" onClick={() => void handleDownload("zip")} className={btnClass("secondary")}><FileArchive size={12} aria-hidden />ZIP</button>
          </div>
          {hasMultipleXliff && xliffFirstLocale ? (
            <p id={xliffHintId} role="note" className="text-xs leading-relaxed text-fg-2">
              첫 언어 XLIFF({localeLabel(xliffFirstLocale)})만 내려받아요. 전체 언어는 ZIP을 이용해 주세요.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
