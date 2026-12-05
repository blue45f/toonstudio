/**
 * StudioStoryboardCanvasBalloonPreview.tsx
 *
 * Mode A 콘티 패킷의 3대 프리뷰·주입 뷰:
 * 1) `cards`: 격자 카드 & 컷별 대사 인라인 편집(`45자` 실시간 미터)
 * 2) `scroll-375`: `375px` 모바일 세로 스크롤 S-커브 시선 유도선·이중 로브·여백(`px`) 시뮬레이터
 * 3) `canvas-layers`: `720px` Konva 2D 웹툰 캔버스 프레임·실벡터 말풍선(`doubleBubblePathData` /
 *    `bubblePathData` / `bubblePathDataMulti` / `thoughtTailDots` / `burstStarPathData`) +
 *    연속 화자 이중 로브 병합·S-커브 스태거·4개 국어(`ko|en|ja|es`) 리플로우·꼬리 재스냅 프리뷰
 */
import { useMemo, useState } from "react";
import {
  Copy,
  Crosshair,
  Download,
  Eye,
  GitMerge,
  Globe2,
  Layers,
  LayoutGrid,
  Send,
  Smartphone,
} from "lucide-react";

import {
  BUBBLE_REFLOW_LOCALES,
  LOCALE_TYPOGRAPHY_PROFILES,
  type BubbleReflowLocale,
} from "../lettering/multilingual-bubble-reflow-solver";
import { computeBubbleShapeGeometry } from "../lettering/studio-bubble-custom-shape";
import {
  evaluatePageEyeFlow,
  optimizePageEyeFlowStagger,
} from "../lettering/studio-bubble-double-lobe-flow";
import { reflowAndSnapPagesForLocale } from "../lettering/studio-bubble-multitail-reflow-sync";
import {
  BURST_STAR_VARIANT_PARAMS,
  bubblePathData,
  bubblePathDataMulti,
  burstStarPathData,
  doubleBubblePathData,
  normalizeExtraTails,
  thoughtBubbleBodyPath,
  thoughtTailDots,
} from "../lettering/studio-bubble-path";
import type { SpeakerAnchorPreset } from "../lettering/studio-bubble-viewport-tail-snap";
import { stagePendingStudioScriptSeed } from "../lettering/studio-pending-script-seed";
import { seedPanelsFromScript } from "../lettering/studio-script-to-panels-seed";
import { deidentifyInternalDraftText } from "./fresh-ideas-quality-ecosystem";
import {
  MAX_MOBILE_BALLOON_CHARS,
  type FreshIdeasThreeCutStoryboardPacket,
} from "./fresh-ideas-storyboard-seed-packet";
import {
  evaluateStoryboardScrollPreflight,
  wrapKoreanBalloonLinesOptical,
} from "./fresh-ideas-storyboard-scroll-preflight";
import { StudioStoryboardEyeFlowOverlay } from "./StudioStoryboardEyeFlowOverlay";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

type StoryboardPreviewMode = "cards" | "scroll-375" | "canvas-layers";

const SPEAKER_ANCHOR_PRESET_OPTIONS: readonly {
  readonly id: SpeakerAnchorPreset;
  readonly labelKo: string;
}[] = [
  { id: "dialogue-alternating", labelKo: "교차 대화" },
  { id: "left", labelKo: "좌측 화자" },
  { id: "center-closeup", labelKo: "중앙 클로즈업" },
  { id: "right", labelKo: "우측 응답" },
  { id: "chorus-dual", labelKo: "합창 2인 꼬리" },
];

const TAIL_DIRECTION_LABEL_KO: Readonly<Record<string, string>> = {
  bottom: "하단 꼬리",
  top: "상단 꼬리",
  left: "좌측 꼬리",
  right: "우측 꼬리",
};

function countNonSpaceChars(text: string): number {
  return text.replace(/\s+/gu, "").length;
}

function downloadTextFileSafe(filename: string, content: string, mimeType: string): void {
  try {
    if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return;
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  } catch {
    // JSDOM 등 createObjectURL 미지원 환경 안전 폴백
  }
}

const BUBBLE_VARIANT_BADGE_KO: Readonly<Record<string, string>> = {
  round: "일반 타원 말풍선",
  double: "시간차 이중 로브 말풍선",
  thought: "속마음 구름 말풍선",
  shout: "외침 가시 말풍선",
  caption: "내레이션 사각 박스",
};

export interface StudioStoryboardCanvasBalloonPreviewProps {
  readonly disabled?: boolean;
  readonly packet: FreshIdeasThreeCutStoryboardPacket;
  readonly privacyMaskEnabled?: boolean;
  readonly onUpdateStoryboardCutDialogue?: (cutNumber: number, nextDialogueKo: string) => void;
  readonly onCopyStoryboardScript?: (scriptText: string) => void;
}

export function StudioStoryboardCanvasBalloonPreview({
  disabled = false,
  packet,
  privacyMaskEnabled = false,
  onUpdateStoryboardCutDialogue,
  onCopyStoryboardScript,
}: StudioStoryboardCanvasBalloonPreviewProps) {
  const [viewMode, setViewMode] = useState<StoryboardPreviewMode>("cards");
  const [stageNoticeKo, setStageNoticeKo] = useState<string>("");
  const [speakerPresetByCut, setSpeakerPresetByCut] = useState<
    Readonly<Record<number, SpeakerAnchorPreset>>
  >({});
  const [previewLocale, setPreviewLocale] = useState<BubbleReflowLocale>("ko");
  const [autoDoubleLobe, setAutoDoubleLobe] = useState<boolean>(true);
  const [staggerEyeFlow, setStaggerEyeFlow] = useState<boolean>(false);

  const applyMask = (text: string) =>
    privacyMaskEnabled ? deidentifyInternalDraftText(text) : text;

  const scrollPreflight = useMemo(
    () =>
      evaluateStoryboardScrollPreflight(
        packet,
        privacyMaskEnabled ? deidentifyInternalDraftText : (raw) => raw,
      ),
    [packet, privacyMaskEnabled],
  );

  // 인라인 편집된 최신 scriptText, 화자 프리셋, 연속 대사 이중 로브 자동 병합을 실시간 반영
  const liveCanvasSeed = useMemo(() => {
    const effectiveScript = privacyMaskEnabled
      ? deidentifyInternalDraftText(packet.scriptText)
      : packet.scriptText;
    return seedPanelsFromScript(effectiveScript, {
      pageIdPrefix: `conti-${packet.packetId}`,
      canvasWidth: 720,
      cutsPerPage: packet.cutCountOption,
      speakerAnchorPresetByCut: speakerPresetByCut,
      autoMergeDoubleLobe: autoDoubleLobe,
    });
  }, [
    autoDoubleLobe,
    packet.cutCountOption,
    packet.packetId,
    packet.scriptText,
    privacyMaskEnabled,
    speakerPresetByCut,
  ]);

  const staggeredPages = useMemo(
    () =>
      staggerEyeFlow
        ? optimizePageEyeFlowStagger(liveCanvasSeed.pages, { canvasWidth: 720 }).pages
        : liveCanvasSeed.pages,
    [liveCanvasSeed.pages, staggerEyeFlow],
  );

  const localizedPreviewResult = useMemo(() => {
    if (previewLocale === "ko") return null;
    return reflowAndSnapPagesForLocale(staggeredPages, {
      locale: previewLocale,
      jaTategaki: previewLocale === "ja",
      canvasWidth: 720,
      simulateExpansionWhenUntranslated: true,
    });
  }, [previewLocale, staggeredPages]);

  const activePages = localizedPreviewResult ? localizedPreviewResult.pages : staggeredPages;

  const handleStageToStoryEditor = () => {
    const effectiveScript = applyMask(packet.scriptText);
    const staged = stagePendingStudioScriptSeed({
      packetId: packet.packetId,
      sourceLabelKo: `${packet.sourceTitleKo} (${packet.lensIndexTag} · ${packet.v3LensAngleKo})`,
      scriptText: effectiveScript,
      cutCount: liveCanvasSeed.totalCutCount,
      dialogueCount: liveCanvasSeed.totalDialogueCount,
      speakerAnchorPresetByCut: speakerPresetByCut,
    });
    const msg = `스토리 에디터 주입 예약 완료 (${staged.cutCount}컷 프레임 · Konva 꼬리 스냅 말풍선 ${staged.dialogueCount}개)`;
    setStageNoticeKo(msg);
    onCopyStoryboardScript?.(effectiveScript);
  };

  const firstPage = activePages[0];
  const firstPageCanvasH = liveCanvasSeed.pages[0]?.canvasH ?? 1280;
  const canvasEyeFlow = useMemo(
    () =>
      evaluatePageEyeFlow(firstPage ?? { id: "empty", elements: [] }, {
        viewportWidthPx: 375,
        scaleFromCanvasWidthPx: 720,
      }),
    [firstPage],
  );
  const frameElements = useMemo(
    () => (firstPage?.elements ?? []).filter((el) => el.type === "frame"),
    [firstPage],
  );
  const dialogueElements = useMemo(
    () => (firstPage?.elements ?? []).filter((el) => el.type !== "frame"),
    [firstPage],
  );

  return (
    <div
      data-testid="fresh-ideas-v3-storyboard-packet-preview"
      className="mt-1 flex flex-col gap-2.5 rounded-lg border border-accent/50 bg-card p-3 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-fg">
            {packet.cutCountOption}컷 콘티 초안 패킷 · {packet.lensIndexTag} {packet.v3LensAngleKo} (
            {packet.generationModeLabelKo})
          </span>
          {packet.isHybrid4060 && (
            <span
              data-testid="fresh-ideas-v3-hybrid-splice-badge"
              className="inline-flex items-center gap-1 rounded border border-accent/50 bg-raised px-2 py-0.5 font-mono text-xs text-fg"
            >
              <GitMerge size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
              <span>40/60 컷 접합</span>
            </span>
          )}
          <span
            data-testid="fresh-ideas-mode-a-scroll-summary"
            className="rounded border border-line bg-panel px-2 py-0.5 font-mono text-xs tabular-nums text-fg-2"
          >
            {scrollPreflight.summaryBadgeKo}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs tabular-nums">
          <span
            data-testid="fresh-ideas-v3-mobile-legibility-badge"
            className={packet.allCutsMobileLegible ? "text-good" : "text-warn"}
          >
            {packet.allCutsMobileLegible ? "모바일 45자 이내 적정" : "말풍선 길이 점검"}
          </span>
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-mode-a-download-sheet-btn"
            onClick={() => {
              downloadTextFileSafe(
                `conti-preflight-${packet.packetId}.md`,
                scrollPreflight.shootingSheetMarkdownKo,
                "text/markdown;charset=utf-8",
              );
              onCopyStoryboardScript?.(scrollPreflight.shootingSheetMarkdownKo);
            }}
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 font-sans text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
          >
            <Download size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
            <span>연출표 .md 저장</span>
          </button>
          {onCopyStoryboardScript && (
            <button
              type="button"
              disabled={disabled}
              data-testid="fresh-ideas-v3-copy-script-btn"
              onClick={() => onCopyStoryboardScript(applyMask(packet.scriptText))}
              className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 font-sans text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
            >
              <Copy size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
              <span>콘티 대본 복사</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="콘티 프리뷰 모드 전환" className="flex flex-wrap gap-1.5">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "cards"}
            disabled={disabled}
            data-testid="fresh-ideas-view-mode-cards"
            onClick={() => setViewMode("cards")}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
              viewMode === "cards"
                ? "border-accent bg-raised font-medium text-fg"
                : "border-line bg-panel text-fg-3 hover:bg-raised"
            } ${MOTION_BTN}`}
          >
            <LayoutGrid size={13} strokeWidth={1.5} aria-hidden />
            <span>격자·인라인 편집</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "scroll-375"}
            disabled={disabled}
            data-testid="fresh-ideas-mode-a-scroll-view-toggle"
            onClick={() => setViewMode("scroll-375")}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
              viewMode === "scroll-375"
                ? "border-accent bg-raised font-medium text-fg"
                : "border-line bg-panel text-fg-3 hover:bg-raised"
            } ${MOTION_BTN}`}
          >
            <Smartphone size={13} strokeWidth={1.5} aria-hidden />
            <span>375px 스크롤 프리플라이트</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "canvas-layers"}
            disabled={disabled}
            data-testid="fresh-ideas-view-mode-canvas-layers"
            onClick={() => setViewMode("canvas-layers")}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
              viewMode === "canvas-layers"
                ? "border-accent bg-raised font-medium text-fg"
                : "border-line bg-panel text-fg-3 hover:bg-raised"
            } ${MOTION_BTN}`}
          >
            <Layers size={13} strokeWidth={1.5} aria-hidden />
            <span>720px 캔버스 말풍선 레이어 ({dialogueElements.length}개)</span>
          </button>
        </div>

        <button
          type="button"
          disabled={disabled}
          data-testid="fresh-ideas-stage-canvas-seed-btn"
          onClick={handleStageToStoryEditor}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg hover:bg-panel ${MOTION_BTN}`}
        >
          <Send size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
          <span>스토리 에디터 말풍선 레이어로 주입 예약</span>
        </button>
      </div>

      {stageNoticeKo && (
        <p
          role="status"
          data-testid="fresh-ideas-stage-canvas-notice"
          className="rounded-lg border border-good/40 bg-good/10 px-3 py-1.5 font-mono text-xs text-good"
        >
          {stageNoticeKo}
        </p>
      )}

      {viewMode === "cards" && (
        <div
          className={`grid grid-cols-1 gap-2 ${
            packet.cutCountOption === 4 ? "sm:grid-cols-4" : "sm:grid-cols-3"
          }`}
        >
          {packet.cuts.map((cut) => {
            const nonSpaceCount = countNonSpaceChars(cut.dialogueDraftKo);
            const overLimit = nonSpaceCount > MAX_MOBILE_BALLOON_CHARS;
            return (
              <article
                key={cut.cutNumber}
                data-testid={`fresh-ideas-v3-storyboard-cut-${cut.cutNumber}`}
                className="flex flex-col gap-1.5 rounded-lg border border-line bg-panel p-2.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-xs font-medium tabular-nums text-fg">
                    컷 {cut.cutNumber} · {cut.beatRoleKo}
                  </span>
                  <span
                    data-testid={`fresh-ideas-v3-cut-char-meter-${cut.cutNumber}`}
                    className={`rounded border px-1.5 py-0.5 font-mono text-xs tabular-nums ${
                      overLimit
                        ? "border-warn/50 bg-warn/10 text-warn"
                        : "border-line bg-card text-fg-2"
                    }`}
                  >
                    {cut.cameraShotCode} · {nonSpaceCount}/{MAX_MOBILE_BALLOON_CHARS}자
                  </span>
                </div>
                <p className="text-xs leading-4 text-fg-2">
                  <strong className="text-fg">구도:</strong> {cut.compositionKo}
                </p>
                {onUpdateStoryboardCutDialogue && !privacyMaskEnabled ? (
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-medium text-fg-2">대사 초안:</span>
                    <input
                      type="text"
                      disabled={disabled}
                      aria-label={`컷 ${cut.cutNumber} 대사 초안`}
                      data-testid={`fresh-ideas-v3-cut-dialogue-input-${cut.cutNumber}`}
                      value={cut.dialogueDraftKo}
                      onChange={(e) => onUpdateStoryboardCutDialogue(cut.cutNumber, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
                    />
                  </label>
                ) : (
                  <p className="text-xs leading-4 text-fg">
                    <strong className="text-fg-2">대사 초안:</strong> {applyMask(cut.dialogueDraftKo)}
                  </p>
                )}
                <p className="text-xs leading-4 text-fg-3">
                  <strong className="text-fg-2">조명 힌트:</strong> {cut.lightingHintKo}
                </p>
              </article>
            );
          })}
        </div>
      )}

      {viewMode === "scroll-375" && (
        <StudioStoryboardEyeFlowOverlay
          cuts={packet.cuts}
          preflight={scrollPreflight}
          disabled={disabled}
        />
      )}

      {viewMode === "canvas-layers" && firstPage && (
        <div
          data-testid="fresh-ideas-canvas-balloon-preview"
          className="grid grid-cols-1 gap-3 lg:grid-cols-12"
        >
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-3 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs tabular-nums text-fg-3">
              <span className="font-medium text-fg">
                720 × {firstPageCanvasH}px Konva 2D 이중 로브·다중 꼬리 자동 스냅 와이어프레임
              </span>
              <span
                data-testid="fresh-ideas-canvas-eyeflow-score"
                className={canvasEyeFlow.passed ? "text-good" : "text-warn"}
              >
                {canvasEyeFlow.summaryKo}
              </span>
            </div>

            <div
              role="group"
              aria-label="720px 이중 로브·시선 스태거·다국어 리플로우 제어"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5"
            >
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={autoDoubleLobe}
                  data-testid="fresh-ideas-canvas-double-lobe-toggle"
                  onClick={() => setAutoDoubleLobe((prev) => !prev)}
                  className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs ${
                    autoDoubleLobe
                      ? "border-accent bg-raised font-semibold text-fg"
                      : "border-line bg-panel text-fg-3 hover:bg-raised"
                  } ${MOTION_BTN}`}
                >
                  <GitMerge size={12} className="text-accent" aria-hidden />
                  <span>연속 대사 이중말풍선 병합</span>
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={staggerEyeFlow}
                  data-testid="fresh-ideas-canvas-eyeflow-stagger-toggle"
                  onClick={() => setStaggerEyeFlow((prev) => !prev)}
                  className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs ${
                    staggerEyeFlow
                      ? "border-accent bg-raised font-semibold text-fg"
                      : "border-line bg-panel text-fg-3 hover:bg-raised"
                  } ${MOTION_BTN}`}
                >
                  <Eye size={12} className="text-accent" aria-hidden />
                  <span>S-커브 시선 스태거</span>
                </button>
                <span className="inline-flex items-center gap-1 pl-1 pr-1 font-mono text-xs text-fg-2">
                  <Globe2 size={12} className="text-accent" aria-hidden />
                  리플로우:
                </span>
                {BUBBLE_REFLOW_LOCALES.map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    disabled={disabled}
                    aria-pressed={previewLocale === loc}
                    data-testid={`fresh-ideas-canvas-locale-${loc}`}
                    onClick={() => setPreviewLocale(loc)}
                    className={`min-h-11 rounded-lg border px-2.5 text-xs ${
                      previewLocale === loc
                        ? "border-accent bg-raised font-semibold text-fg"
                        : "border-line bg-panel text-fg-3 hover:bg-raised"
                    } ${MOTION_BTN}`}
                  >
                    {LOCALE_TYPOGRAPHY_PROFILES[loc].labelKo}
                    {loc === "ja" ? "(세로)" : ""}
                  </button>
                ))}
              </div>
              {localizedPreviewResult ? (
                <span
                  data-testid="fresh-ideas-canvas-locale-summary"
                  className="font-mono text-xs tabular-nums text-accent"
                >
                  크기 자동 확장 {localizedPreviewResult.resizedBubbleCount}건 · 합창 꼬리 재스냅{" "}
                  {localizedPreviewResult.multiTailResnappedCount}건
                </span>
              ) : null}
            </div>

            <div className="flex flex-col gap-3 rounded-lg border border-line bg-card p-3">
              {frameElements.map((frame, fIdx) => {
                const cutNumber = frame.order ?? fIdx + 1;
                const activePreset = speakerPresetByCut[cutNumber] ?? "dialogue-alternating";
                const childDialogues = dialogueElements.filter((el) => el.frameId === frame.id);
                const fx = frame.x ?? 48;
                const fy = frame.y ?? 120;
                const fw = frame.width ?? 624;
                const fh = frame.height ?? 600;

                return (
                  <div
                    key={frame.id}
                    data-testid={`fresh-ideas-canvas-frame-${fIdx + 1}`}
                    className="flex flex-col gap-2 rounded-lg border-2 border-fg/25 bg-panel p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-xs tabular-nums text-fg-3">
                      <span className="font-medium text-fg">{frame.name}</span>
                      <span>
                        ({fx}, {fy}) · {fw}×{fh}px
                      </span>
                    </div>

                    <div
                      role="group"
                      aria-label={`컷 ${cutNumber} 화자 꼬리 앵커 프리셋`}
                      className="flex flex-wrap items-center gap-1"
                    >
                      <span className="inline-flex items-center gap-1 pr-1 font-mono text-xs text-fg-3">
                        <Crosshair size={12} className="text-accent" aria-hidden />
                        화자 스냅:
                      </span>
                      {SPEAKER_ANCHOR_PRESET_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={disabled}
                          aria-pressed={activePreset === opt.id}
                          data-testid={`fresh-ideas-cut-${cutNumber}-anchor-${opt.id}`}
                          onClick={() =>
                            setSpeakerPresetByCut((prev) => ({ ...prev, [cutNumber]: opt.id }))
                          }
                          className={`min-h-11 rounded-lg border px-2.5 text-xs ${
                            activePreset === opt.id
                              ? "border-accent bg-raised font-semibold text-fg"
                              : "border-line bg-card text-fg-3 hover:bg-raised"
                          } ${MOTION_BTN}`}
                        >
                          {opt.labelKo}
                        </button>
                      ))}
                    </div>

                    <svg
                      viewBox={`0 0 ${fw} ${fh}`}
                      role="img"
                      aria-label={`컷 ${cutNumber} Konva 말풍선 꼬리 벡터 프리뷰`}
                      data-testid={`fresh-ideas-konva-svg-stage-${cutNumber}`}
                      className="h-auto max-h-48 w-full rounded-md border border-line bg-card"
                    >
                      {childDialogues.map((dlg) => {
                        if (dlg.type !== "bubble") return null;
                        const bx = (dlg.x ?? fx + 28) - fx;
                        const by = (dlg.y ?? fy + 32) - fy;
                        const bw = dlg.width ?? 320;
                        const bh = dlg.height ?? 96;
                        const anchorPt = dlg.tailAnchorPoint;
                        const ax = anchorPt ? anchorPt.x - fx : bx + bw * 0.5;
                        const ay = anchorPt ? anchorPt.y - fy : by + bh + 48;
                        const extraTails = normalizeExtraTails(dlg.extraTails);
                        const geom = computeBubbleShapeGeometry({
                          width: bw,
                          height: bh,
                          theme: "classic",
                          tail: dlg.tail ?? "left",
                          tailDirection: dlg.tailDirection ?? "bottom",
                          tailXRatio: dlg.tailXRatio ?? 0.35,
                          tailHeight: dlg.tailHeight ?? 30,
                          extraTails,
                        });
                        const pathD =
                          dlg.variant === "double"
                            ? doubleBubblePathData(bw, bh, geom.tailSpec)
                            : dlg.variant === "shout"
                              ? burstStarPathData(
                                  bw,
                                  bh,
                                  BURST_STAR_VARIANT_PARAMS.shout.points,
                                  36,
                                  68,
                                )
                              : dlg.variant === "thought"
                                ? thoughtBubbleBodyPath(bw, bh)
                                : geom.extraTails.length > 0
                                  ? bubblePathDataMulti(bw, bh, geom.radius, [
                                      ...(geom.tailSpec ? [geom.tailSpec] : []),
                                      ...geom.extraTails,
                                    ])
                                  : bubblePathData(bw, bh, geom.radius, geom.tailSpec);
                        const thoughtDots =
                          dlg.variant === "thought"
                            ? thoughtTailDots({
                                width: bw,
                                height: bh,
                                direction: dlg.tailDirection ?? "bottom",
                                mirror: dlg.tail === "right" ? "right" : "left",
                                ratio: dlg.tailXRatio,
                                length: dlg.tailHeight,
                              })
                            : [];
                        return (
                          <g key={`vec-${dlg.id}`}>
                            <line
                              x1={bx + bw * 0.5}
                              y1={by + bh * 0.5}
                              x2={ax}
                              y2={ay}
                              stroke="currentColor"
                              strokeOpacity={0.32}
                              strokeWidth={2}
                              strokeDasharray="6 5"
                            />
                            <circle cx={ax} cy={ay} r={8} fill="var(--color-accent)" opacity={0.85} />
                            {(dlg.extraTailAnchorPoints ?? []).map((ept, eIdx) => {
                              const eax = ept.x - fx;
                              const eay = ept.y - fy;
                              return (
                                <g
                                  key={`extra-ray-${eIdx}`}
                                  data-testid={`fresh-ideas-konva-extra-tail-ray-${cutNumber}-${eIdx + 1}`}
                                >
                                  <line
                                    x1={bx + bw * 0.5}
                                    y1={by + bh * 0.5}
                                    x2={eax}
                                    y2={eay}
                                    stroke="currentColor"
                                    strokeOpacity={0.28}
                                    strokeWidth={2}
                                    strokeDasharray="4 4"
                                  />
                                  <circle cx={eax} cy={eay} r={7} fill="var(--color-accent)" opacity={0.75} />
                                </g>
                              );
                            })}
                            <g transform={`translate(${bx}, ${by})`}>
                              <path
                                d={pathD}
                                data-variant={dlg.variant ?? "round"}
                                fill="var(--color-raised)"
                                stroke="var(--color-fg)"
                                strokeWidth={3}
                                strokeLinejoin="round"
                              />
                              {thoughtDots.map((dot, dotIdx) => (
                                <ellipse
                                  key={dotIdx}
                                  cx={dot.x}
                                  cy={dot.y}
                                  rx={dot.rx}
                                  ry={dot.ry}
                                  fill="var(--color-raised)"
                                  stroke="var(--color-fg)"
                                  strokeWidth={2.4}
                                />
                              ))}
                            </g>
                          </g>
                        );
                      })}
                    </svg>

                    <div className="flex flex-col gap-2 py-1">
                      {childDialogues.map((dlg, dIdx) => {
                        const alignRight =
                          dlg.tail === "right" || (!dlg.tail && (dlg.x ?? 0) > 220);
                        const variantKey = dlg.variant ?? "caption";
                        const variantLabel = BUBBLE_VARIANT_BADGE_KO[variantKey] ?? "식자 레이어";
                        const lines = wrapKoreanBalloonLinesOptical(dlg.text ?? "", 15);
                        const extraCount = dlg.extraTails?.length ?? 0;
                        const tailInfoKo =
                          dlg.type === "bubble" && dlg.tailDirection
                            ? ` · ${TAIL_DIRECTION_LABEL_KO[dlg.tailDirection] ?? dlg.tailDirection}(비율 ${dlg.tailXRatio ?? 0.35}, ${dlg.tailHeight ?? 30}px${extraCount > 0 ? `, 합창 ${1 + extraCount}갈래` : ""})`
                            : "";
                        const sizeInfoKo =
                          dlg.width && dlg.height
                            ? ` · ${dlg.width}×${dlg.height}px${dlg.vertical ? "·세로쓰기" : ""}`
                            : "";
                        return (
                          <div
                            key={dlg.id}
                            data-testid={`fresh-ideas-canvas-balloon-${fIdx + 1}-${dIdx + 1}`}
                            className={`flex max-w-[82%] flex-col gap-1 px-3 py-2 text-xs text-fg ${
                              alignRight ? "self-end" : "self-start"
                            } ${
                              variantKey === "caption"
                                ? "rounded-md border border-line bg-card"
                                : variantKey === "thought"
                                  ? "rounded-2xl border border-dashed border-accent bg-raised"
                                  : variantKey === "shout"
                                    ? "rounded-lg border-2 border-accent bg-raised font-medium"
                                    : "rounded-2xl border border-accent/60 bg-raised"
                            }`}
                          >
                            <span
                              data-testid={`fresh-ideas-canvas-tail-meta-${fIdx + 1}-${dIdx + 1}`}
                              className="font-mono text-xs tabular-nums text-fg-3"
                            >
                              {dlg.name} · {variantLabel} ({dlg.x},{dlg.y}){sizeInfoKo}
                              {tailInfoKo}
                            </span>
                            <div className="whitespace-pre-line leading-4">{lines.join("\n")}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div
            data-testid="fresh-ideas-canvas-layer-tree"
            className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-3 lg:col-span-5"
          >
            <span className="text-xs font-medium text-fg">
              비파괴 Konva 캔버스 레이어 트리 &amp; 화자 꼬리 바인딩
            </span>
            <p className="text-xs leading-4 text-fg-3">
              스토리 에디터 주입 시 배경·작화 레이어와 분리된 독립 벡터 프레임·말풍선 레이어로 생성되며,{" "}
              <code>double</code> 이중 로브·<code>extraTails</code>·<code>tailAnchorPoint</code>가 함께 이관돼 시간차 대사와 다국어 리플로우 시에도 화자 입 방향을 자동 추적해요.
            </p>
            <ul className="space-y-1.5 font-mono text-xs tabular-nums">
              {liveCanvasSeed.bindings.map((binding) => (
                <li
                  key={binding.frameElementId}
                  className="rounded-lg border border-line bg-card px-2.5 py-2 text-fg-2"
                >
                  <div className="font-medium text-fg">
                    [Frame] 컷 {binding.cutNumber} ({binding.frameElementId})
                  </div>
                  {binding.dialogueBindings.map((db) => (
                    <div key={db.elementId} className="mt-1 pl-2 text-fg-3">
                      ↳ [{db.seededVariant === "double" ? "double" : db.kind}] {db.speaker ?? "내레이션"} ·{" "}
                      {db.elementId}
                      {db.seededTailDirection
                        ? ` (${db.seededTailDirection} r=${db.seededTailXRatio} h=${db.seededTailHeight}px${db.seededExtraTailCount ? ` +합창 ${db.seededExtraTailCount}갈래` : ""})`
                        : ""}
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
