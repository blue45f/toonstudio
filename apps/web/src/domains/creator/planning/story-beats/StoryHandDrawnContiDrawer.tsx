/**
 * 다중 손그림 콘티 이미지 + 라돈 기울어짐 수평 보정 + Sauvola 조명 그림자 보정 + 캐릭터 시트 + 동반 대본 통합 분석 드로어.
 */
import { ArrowDown, ArrowUp, CheckCircle2, Compass, Download, Eraser, FileImage, Merge, Scissors, SunMedium, Trash2, UserPlus } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { detectSketchCuts } from "../studio-sketch-storyboard";
import { StoryContiBoundaryPreview, StoryContiCropThumbnail } from "./StoryContiBoundaryPreview";
import { STORY_DOCUMENT_MAX_CHARS } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  cleanContiSketchPencilSmudges,
  exportContiCenterlineInkSvg,
} from "./story-conti-centerline-ink-cleaner";
import { rectifyTiltedContiSketchGrid } from "./story-conti-deskew-rectifier";
import { normalizeContiSketchGridSauvola } from "./story-conti-lighting-normalizer";
import { rectifyKeystoneContiSketchGrid } from "./story-conti-perspective-homography";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  editContiPageCut,
  synthesizeHandDrawnContiToStory,
  updateContiPageSensitivity,
  type CharacterSheetAttachment,
  type HandDrawnContiPageDraft,
  type SynthesizedContiResult,
} from "./story-hand-drawn-conti-analysis";
import { adjustContiPageCutRect } from "./story-hand-drawn-conti-geometry";
import { decodeContiPageToDraft, prepareContiPanelImages } from "./story-hand-drawn-conti-raster";
import { storyImageText as t } from "./story-image-copy";
import { readStoryImageFileDetails } from "./story-image-raster";
import { isWordDocument, readWrittenText, WRITTEN_TEXT_ACCEPT } from "../../text-import/read-written-text";

export interface StoryHandDrawnContiDrawerProps {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
  readonly onApplySynthesizedConti: (result: SynthesizedContiResult) => void;
  readonly onClose: () => void;
}

const MAX_CHARACTER_SHEETS = 6;
const MAX_COMPANION_SCRIPT_CHARS = 80_000;
const SCRIPT_LIMIT_MESSAGE = "동반 대본이 8만 자를 넘어요. 기존 대본은 그대로 두었으니 회차를 나눠 다시 올려 주세요.";

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryHandDrawnContiDrawer({
  document: storyDoc,
  disabled = false,
  onApplySynthesizedConti,
  onClose,
}: StoryHandDrawnContiDrawerProps) {
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const section = sectionRef.current;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.stopPropagation();
      onClose();
    };
    section?.addEventListener("keydown", onEscape);
    return () => section?.removeEventListener("keydown", onEscape);
  }, [onClose]);
  const pageInputRef = useRef<HTMLInputElement>(null);
  const sheetInputRef = useRef<HTMLInputElement>(null);
  const scriptFileInputRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(1);
  const applyControllerRef = useRef<AbortController | null>(null);
  useEffect(() => () => applyControllerRef.current?.abort(), [storyDoc.projectId, disabled]);

  const [pages, setPages] = useState<readonly HandDrawnContiPageDraft[]>([]);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [editedPageIds, setEditedPageIds] = useState<readonly string[]>([]);
  const [selectedCutId, setSelectedCutId] = useState<string | null>(null);
  const [characterSheets, setCharacterSheets] = useState<readonly CharacterSheetAttachment[]>([]);
  const [companionScript, setCompanionScript] = useState<string>(storyDoc.rawScript);
  const [attachSketchAsCutImage, setAttachSketchAsCutImage] = useState(true);
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const activePage = pages.find((p) => p.pageId === activePageId) ?? pages[0] ?? null;
  const totalDetectedCuts = pages.reduce((sum, p) => sum + p.cuts.length, 0);
  const selectedBoundary = activePage?.cuts.find((cut) => cut.id === selectedCutId) ?? activePage?.cuts[0];

  const editCut = (page: HandDrawnContiPageDraft, cutId: string, operation: Parameters<typeof editContiPageCut>[2]) => {
    setPages((prev) => prev.map((item) => (item.pageId === page.pageId ? editContiPageCut(item, cutId, operation) : item)));
    setEditedPageIds((prev) => (prev.includes(page.pageId) ? prev : [...prev, page.pageId]));
  };
  const nudgeBoundary = (axis: "width" | "height", delta: number) => {
    if (!activePage || !selectedBoundary || disabled || busy || applying) return;
    setPages((prev) =>
      prev.map((page) => {
        if (page.pageId !== activePage.pageId) return page;
        const current = page.cuts.find(({ id }) => id === selectedBoundary.id);
        if (!current) return page;
        const edge = axis === "width" ? "x" : "y";
        return adjustContiPageCutRect(page, current.id, {
          [edge]: current.rect[edge] - delta / 2,
          [axis]: current.rect[axis] + delta,
        });
      }),
    );
    setEditedPageIds((prev) => (prev.includes(activePage.pageId) ? prev : [...prev, activePage.pageId]));
  };
  const redetectPage = (page: HandDrawnContiPageDraft, sensitivity: number) => {
    setPages((prev) => prev.map((item) => (item.pageId === page.pageId ? updateContiPageSensitivity(item, sensitivity) : item)));
    setEditedPageIds((prev) => prev.filter((id) => id !== page.pageId));
    setSelectedCutId(null);
    setStatusMessage(t("선택한 페이지의 컷 경계를 다시 감지했어요.", "Detected panel boundaries again for the selected page."));
  };

  const handleNormalizePageLighting = (page: HandDrawnContiPageDraft) => {
    if (disabled || busy || applying) return;
    const normalizedGrid = normalizeContiSketchGridSauvola(page.grid);
    const detected = detectSketchCuts(normalizedGrid, { sensitivity: page.sensitivity });
    const nextCuts = detected.cuts.length > 0 ? detected.cuts : page.cuts;
    setPages((prev) =>
      prev.map((item) => (item.pageId === page.pageId ? { ...item, grid: normalizedGrid, cuts: nextCuts } : item)),
    );
    setEditedPageIds((prev) => prev.filter((id) => id !== page.pageId));
    setSelectedCutId(null);
    setStatusMessage(`조명 그림자를 평탄화해 컷 경계 ${nextCuts.length}개를 선명하게 다시 감지했어요.`);
  };

  const handleDeskewPage = (page: HandDrawnContiPageDraft) => {
    if (disabled || busy || applying) return;
    const rectified = rectifyTiltedContiSketchGrid(page.grid);
    const detected = detectSketchCuts(rectified.grid, { sensitivity: page.sensitivity });
    const nextCuts = detected.cuts.length > 0 ? detected.cuts : page.cuts;
    setPages((prev) =>
      prev.map((item) => (item.pageId === page.pageId ? { ...item, grid: rectified.grid, cuts: nextCuts } : item)),
    );
    setEditedPageIds((prev) => prev.filter((id) => id !== page.pageId));
    setSelectedCutId(null);
    setStatusMessage(
      rectified.applied
        ? `페이지 기울어짐(${rectified.estimatedSkewDeg}°)을 수평 보정해 컷 경계 ${nextCuts.length}개를 다시 감지했어요.`
        : `이미 수평이 잘 맞아 있어요 (컷 경계 ${nextCuts.length}개 확인).`,
    );
  };

  const handleKeystonePage = (page: HandDrawnContiPageDraft) => {
    if (disabled || busy || applying) return;
    const rectified = rectifyKeystoneContiSketchGrid(page.grid);
    const detected = detectSketchCuts(rectified.grid, { sensitivity: page.sensitivity });
    const nextCuts = detected.cuts.length > 0 ? detected.cuts : page.cuts;
    setPages((prev) =>
      prev.map((item) => (item.pageId === page.pageId ? { ...item, grid: rectified.grid, cuts: nextCuts } : item)),
    );
    setEditedPageIds((prev) => prev.filter((id) => id !== page.pageId));
    setSelectedCutId(null);
    setStatusMessage(
      rectified.applied
        ? `사다리꼴 원근 왜곡(비대칭 ${Math.round(rectified.keystoneAsymmetryRatio * 100)}%)을 호모그래피로 평탄화해 컷 경계 ${nextCuts.length}개를 다시 감지했어요.`
        : `원근 사다리꼴 왜곡이 크지 않아요 (컷 경계 ${nextCuts.length}개 확인).`,
    );
  };

  const handleCleanPencilPage = (page: HandDrawnContiPageDraft) => {
    if (disabled || busy || applying) return;
    const cleaned = cleanContiSketchPencilSmudges(page.grid);
    const detected = detectSketchCuts(cleaned.grid, { sensitivity: page.sensitivity });
    const nextCuts = detected.cuts.length > 0 ? detected.cuts : page.cuts;
    setPages((prev) => prev.map((item) => (item.pageId === page.pageId ? { ...item, grid: cleaned.grid, cuts: nextCuts } : item)));
    setEditedPageIds((prev) => prev.filter((id) => id !== page.pageId));
    setSelectedCutId(null);
    setStatusMessage(`연필 보조선·얼룩 ${Math.round(cleaned.removedSmudgeRatio * 100)}%를 정화해 컷 경계 ${nextCuts.length}개를 또렷하게 감지했어요.`);
  };

  const handleExportCenterlineSvg = (page: HandDrawnContiPageDraft) => {
    if (disabled || busy || applying) return;
    const vec = exportContiCenterlineInkSvg(page.grid, page.cuts);
    triggerStoryTextDownload(`${page.pageId}-centerline-ink.svg`, vec.svgMarkup, "image/svg+xml;charset=utf-8");
    setStatusMessage(`Zhang-Suen 1px 중심선 골격 기반 클린 벡터 선화(.svg · 스트로크 ${vec.strokeCount}개)를 내려받았어요.`);
  };

  const handleUploadPages = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length === 0 || busy || disabled) return;
    if (pages.length + files.length > 12) {
      setStatusMessage("손그림 콘티는 한 번에 최대 12쪽까지 올릴 수 있어요.");
      return;
    }
    setBusy(true);
    setStatusMessage("손그림 콘티 이미지의 컷 경계를 기기에서 감지하고 있어요…");
    try {
      const loaded: HandDrawnContiPageDraft[] = [];
      for (const file of files) {
        loaded.push(await decodeContiPageToDraft(file, seqRef.current++));
      }
      setPages((prev) => [...prev, ...loaded]);
      if (!activePageId && loaded[0]) setActivePageId(loaded[0].pageId);
      const count = loaded.reduce((acc, p) => acc + p.cuts.length, 0);
      setStatusMessage(`콘티 ${loaded.length}쪽에서 컷 후보 ${count}개를 찾았어요. 분할·병합을 검수한 뒤 적용해 주세요.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "콘티 이미지를 읽지 못했어요.");
    } finally {
      setBusy(false);
    }
  };

  const handleUploadCharacterSheets = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length === 0 || busy || disabled || applyControllerRef.current) return;
    if (characterSheets.length + files.length > MAX_CHARACTER_SHEETS) {
      setStatusMessage("캐릭터 시트는 총 6장까지 연결할 수 있어요. 이번 묶음은 추가하지 않았어요.");
      return;
    }
    setBusy(true);
    try {
      const nextSheets: CharacterSheetAttachment[] = [];
      for (const file of files) {
        const { dataUrl } = await readStoryImageFileDetails(file);
        const cleanName = file.name.replace(/\.[^.]+$/u, "").trim() || `등장인물 ${characterSheets.length + nextSheets.length + 1}`;
        nextSheets.push({ id: `sheet-${seqRef.current++}`, name: cleanName, dataUrl });
      }
      setCharacterSheets((prev) => [...prev, ...nextSheets]);
      setStatusMessage(`캐릭터 시트 ${nextSheets.length}장을 연결했어요.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "캐릭터 시트를 읽지 못했어요.");
    } finally {
      setBusy(false);
    }
  };

  const handleUploadScriptText = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || busy || disabled || applyControllerRef.current) return;
    setBusy(true);
    try {
      if (!isWordDocument(file.name) && file.size > 3 * MAX_COMPANION_SCRIPT_CHARS + 3) throw new Error(SCRIPT_LIMIT_MESSAGE);
      const script = await readWrittenText(file);
      if (script.length > MAX_COMPANION_SCRIPT_CHARS) throw new Error(SCRIPT_LIMIT_MESSAGE);
      setCompanionScript(script);
      setStatusMessage(`동반 대본 '${file.name}' 파일을 불러왔어요.`);
    } catch (error) {
      setStatusMessage(error instanceof Error && error.message === SCRIPT_LIMIT_MESSAGE ? SCRIPT_LIMIT_MESSAGE : "대본 텍스트 파일을 읽지 못했어요.");
    } finally {
      setBusy(false);
    }
  };

  const movePage = (pageId: string, dir: -1 | 1) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.pageId === pageId);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      if (!item) return prev;
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleApply = async () => {
    if (pages.length === 0 || totalDetectedCuts === 0 || disabled || busy || applyControllerRef.current) return;
    if (companionScript.length > MAX_COMPANION_SCRIPT_CHARS) {
      setStatusMessage(SCRIPT_LIMIT_MESSAGE);
      return;
    }
    const controller = new AbortController();
    applyControllerRef.current = controller;
    setApplying(true);
    setStatusMessage(t("검수한 컷을 원본에서 자르고 있어요…", "Cropping the reviewed panels from the original images…"));
    try {
      const imageBudget = Math.floor(STORY_DOCUMENT_MAX_CHARS / (attachSketchAsCutImage ? 2 : 1));
      const crops = await prepareContiPanelImages(pages, controller.signal, imageBudget);
      controller.signal.throwIfAborted();
      const result = synthesizeHandDrawnContiToStory({
        doc: storyDoc,
        pages,
        companionScript,
        characterSheets,
        cropCutImageDataUrl: crops,
        attachSketchAsCutImage,
      });
      setStatusMessage(null);
      onApplySynthesizedConti(result);
    } catch (error) {
      if (!controller.signal.aborted) setStatusMessage(error instanceof Error ? error.message : t("콘티 컷을 준비하지 못했어요.", "Could not prepare the storyboard panels."));
    } finally {
      if (applyControllerRef.current === controller) {
        applyControllerRef.current = null;
        setApplying(false);
      }
    }
  };

  return (
    <section
      ref={sectionRef}
      aria-label="손그림 콘티 · 대본 통합 분석"
      data-testid="story-hand-drawn-conti-drawer"
      className="space-y-3 rounded-xl border border-accent/45 bg-panel p-3.5 text-xs [word-break:keep-all]"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
        <div>
          <h4 className="text-sm font-bold text-fg">손그림 콘티 · 대본 통합 분석</h4>
          <p className="mt-0.5 text-xs text-fg-2">
            종이·태블릿 러프 콘티(다중 페이지)의 기울어짐과 조명 그림자를 보정하고 컷을 감지해 대본·캐릭터 시트와 묶습니다.
          </p>
        </div>
        <button type="button" onClick={() => { applyControllerRef.current?.abort(); onClose(); }} className={`${BTN} border-line bg-card text-fg-2 hover:bg-raised hover:text-fg`}>닫기</button>
      </header>

      <fieldset disabled={applying || disabled} className="min-w-0 space-y-3 border-0 p-0">
        <div className="flex flex-wrap items-center gap-2">
          <input ref={pageInputRef} type="file" multiple accept="image/png,image/jpeg,image/webp" aria-label="손그림 콘티 페이지 업로드" data-testid="conti-drawer-page-file-input" className="sr-only" onChange={(e) => { void handleUploadPages(e); }} />
          <button type="button" data-testid="conti-drawer-upload-pages-btn" disabled={disabled || busy} onClick={() => pageInputRef.current?.click()} className={`${BTN} border-accent bg-accent text-on-accent`}>
            <FileImage className="size-3.5" aria-hidden="true" />
            <span>{busy ? "컷 감지 중…" : "손그림 콘티 이미지 올리기 (다중 가능)"}</span>
          </button>

          <input ref={sheetInputRef} type="file" multiple accept="image/png,image/jpeg,image/webp" aria-label="캐릭터 시트 이미지 업로드" data-testid="conti-drawer-sheet-file-input" className="sr-only" onChange={(e) => { void handleUploadCharacterSheets(e); }} />
          <button type="button" disabled={disabled || busy} onClick={() => sheetInputRef.current?.click()} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
            <UserPlus className="size-3.5 text-accent" aria-hidden="true" />
            <span>캐릭터 시트 첨부 ({characterSheets.length}장)</span>
          </button>

          <input ref={scriptFileInputRef} type="file" accept={WRITTEN_TEXT_ACCEPT} aria-label="동반 대본 텍스트 파일 업로드" className="sr-only" onChange={(e) => { void handleUploadScriptText(e); }} />
          <button type="button" disabled={disabled || busy} onClick={() => scriptFileInputRef.current?.click()} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
            <span>대본 파일(.txt/.md/.docx) 불러오기</span>
          </button>
        </div>

        {pages.length > 0 && activePage ? (
          <div className="space-y-2.5 rounded-xl border border-line bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {pages.map((p, idx) => (
                  <div key={p.pageId} className="inline-flex items-center gap-1">
                    <button type="button" aria-pressed={p.pageId === activePage.pageId} onClick={() => { setActivePageId(p.pageId); setSelectedCutId(null); }} className={`${BTN} ${p.pageId === activePage.pageId ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2"}`}>
                      <span>콘티 {idx + 1}쪽 ({p.cuts.length}컷)</span>
                    </button>
                    {pages.length > 1 ? (
                      <>
                        <button type="button" aria-label={`콘티 ${idx + 1}쪽 앞으로`} disabled={idx === 0} onClick={() => movePage(p.pageId, -1)} className="min-h-11 rounded border border-line bg-panel px-1.5 text-fg-2 disabled:opacity-40"><ArrowUp className="size-3" aria-hidden="true" /></button>
                        <button type="button" aria-label={`콘티 ${idx + 1}쪽 뒤로`} disabled={idx === pages.length - 1} onClick={() => movePage(p.pageId, 1)} className="min-h-11 rounded border border-line bg-panel px-1.5 text-fg-2 disabled:opacity-40"><ArrowDown className="size-3" aria-hidden="true" /></button>
                      </>
                    ) : null}
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="conti-drawer-keystone-btn"
                  disabled={disabled || busy}
                  onClick={() => handleKeystonePage(activePage)}
                  className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
                >
                  <Compass className="size-3.5 text-accent" aria-hidden="true" />
                  <span>투시 사다리꼴 보정</span>
                </button>
                <button
                  type="button"
                  data-testid="conti-drawer-deskew-btn"
                  disabled={disabled || busy}
                  onClick={() => handleDeskewPage(activePage)}
                  className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
                >
                  <Compass className="size-3.5 text-accent" aria-hidden="true" />
                  <span>기울어짐 수평 보정</span>
                </button>
                <button
                  type="button"
                  data-testid="conti-drawer-sauvola-normalize-btn"
                  disabled={disabled || busy}
                  onClick={() => handleNormalizePageLighting(activePage)}
                  className={`${BTN} border-accent/45 bg-accent-soft text-accent`}
                >
                  <SunMedium className="size-3.5" aria-hidden="true" />
                  <span>조명 얼룩 자동 보정</span>
                </button>
                <button type="button" data-testid="conti-drawer-clean-pencil-btn" disabled={disabled || busy} onClick={() => handleCleanPencilPage(activePage)} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
                  <Eraser className="size-3.5 text-accent" aria-hidden="true" />
                  <span>연필 보조선 정화</span>
                </button>
                <button type="button" data-testid="conti-drawer-export-centerline-svg-btn" disabled={disabled || busy} onClick={() => handleExportCenterlineSvg(activePage)} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
                  <Download className="size-3.5 text-accent" aria-hidden="true" />
                  <span>중심선 벡터(.svg)</span>
                </button>
              </div>
            </div>

            <StoryContiBoundaryPreview
              key={activePage.pageId}
              page={activePage}
              selectedCutId={selectedBoundary?.id ?? null}
              manuallyEdited={editedPageIds.includes(activePage.pageId)}
              disabled={disabled || busy}
              onSelectCut={setSelectedCutId}
              onNudgeBoundary={nudgeBoundary}
              onRedetect={(sensitivity) => redetectPage(activePage, sensitivity)}
              onRegularizeCuts={(nextCuts, summaryKo) => {
                setPages((prev) => prev.map((it) => (it.pageId === activePage.pageId ? { ...it, cuts: nextCuts } : it)));
                setEditedPageIds((prev) => (prev.includes(activePage.pageId) ? prev : [...prev, activePage.pageId]));
                setStatusMessage(summaryKo);
              }}
            />

            <ol aria-label="감지된 손그림 컷 후보 목록" data-testid="conti-drawer-detected-cuts" className="grid gap-2 sm:grid-cols-2">
              {activePage.cuts.map((cut, idx) => (
                <li key={cut.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel p-2.5">
                  <div>
                    <button type="button" aria-pressed={selectedBoundary?.id === cut.id} onClick={() => setSelectedCutId(cut.id)} className="inline-flex min-h-11 items-center gap-2 rounded px-1.5 font-semibold text-fg tabular-nums aria-pressed:bg-accent-soft focus-visible:outline focus-visible:outline-accent">
                      <StoryContiCropThumbnail page={activePage} rect={cut.rect} />
                      {t(`컷 ${idx + 1} 경계 보기`, `View panel ${idx + 1} boundary`)}
                    </button>
                    <span className="ml-1.5 text-fg-2 tabular-nums">{Math.round(cut.rect.width * 100)}×{Math.round(cut.rect.height * 100)}%</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <button type="button" title="위아래로 나누기" onClick={() => editCut(activePage, cut.id, "split-h")} className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg hover:bg-raised"><Scissors className="inline size-3" aria-hidden="true" /> 상하</button>
                    <button type="button" title="좌우로 나누기" onClick={() => editCut(activePage, cut.id, "split-v")} className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg hover:bg-raised">좌우</button>
                    <button type="button" disabled={idx >= activePage.cuts.length - 1} title="다음 컷과 합치기" onClick={() => editCut(activePage, cut.id, "merge-next")} className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg hover:bg-raised disabled:opacity-40"><Merge className="inline size-3" aria-hidden="true" /> 합치기</button>
                    <button type="button" aria-label={`손그림 컷 ${idx + 1} 제외`} onClick={() => editCut(activePage, cut.id, "delete")} className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg-2 hover:text-fg"><Trash2 className="inline size-3" aria-hidden="true" /></button>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        <label className="grid gap-1 text-xs font-semibold text-fg-2">
          <span>동반 스토리 대본 (선택 — 넣으면 컷 순서대로 대사·화자·감정 비트를 자동 매칭해요)</span>
          <textarea rows={3} data-testid="conti-drawer-companion-script" value={companionScript} onChange={(e) => setCompanionScript(e.target.value)} placeholder="[컷 1] 지문과 화자: 대사를 적어 두면 감지된 손그림 컷과 순서대로 결합됩니다." className="w-full rounded-lg border border-line bg-card p-2.5 text-xs font-normal text-fg" />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
          <label className="inline-flex min-h-11 items-center gap-2 text-xs text-fg">
            <input type="checkbox" checked={attachSketchAsCutImage} onChange={(e) => setAttachSketchAsCutImage(e.target.checked)} />
            <span>손그림 컷을 밑그림 레이어로 함께 배치(끄면 AI 생성용 구도 참조로만 연결)</span>
          </label>

          <button type="button" data-testid="conti-drawer-apply-btn" disabled={disabled || busy || totalDetectedCuts === 0} onClick={() => { void handleApply(); }} className={`${BTN} border-accent bg-accent text-on-accent`}>
            <CheckCircle2 className="size-3.5" aria-hidden="true" />
            <span className="tabular-nums">검토한 {totalDetectedCuts}컷 분석 시작 · 장면 프롬프트 생성</span>
          </button>
        </div>
      </fieldset>
      {statusMessage ? <p role="status" className="rounded-lg border border-line bg-card px-3 py-2 text-xs text-fg">{statusMessage}</p> : null}
    </section>
  );
}
