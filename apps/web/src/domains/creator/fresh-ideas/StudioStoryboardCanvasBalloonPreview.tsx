/**
 * StudioStoryboardCanvasBalloonPreview.tsx
 *
 * Mode A 콘티 패킷의 3대 프리뷰·주입 뷰:
 * 1) `cards`: 격자 카드 & 컷별 대사 인라인 편집(`45자` 실시간 미터)
 * 2) `scroll-375`: `375px` 모바일 세로 스크롤 리듬·광학 줄바꿈·여백(`px`) 시뮬레이터
 * 3) `canvas-layers`: `720px` Konva 2D 웹툰 캔버스 프레임·실벡터 말풍선(`bubblePathData` / `bubblePathDataMulti` /
 *    `thoughtTailDots` / `burstStarPathData`) 다중 화자 합창 꼬리 스냅 + 4개 국어(`ko|en|ja|es`) 리플로우·꼬리 재스냅 프리뷰
 */
import { useMemo, useState } from "react";
import {
  Copy,
  Download,
  Film,
  GitMerge,
  Layers,
  LayoutGrid,
  Send,
  Smartphone,
} from "lucide-react";

import type { BubbleReflowLocale } from "../lettering/multilingual-bubble-reflow-solver";
import { reflowAndSnapPagesForLocale } from "../lettering/studio-bubble-multitail-reflow-sync";
import type { SpeakerAnchorPreset } from "../lettering/studio-bubble-viewport-tail-snap";
import { stagePendingStudioScriptSeed } from "../lettering/studio-pending-script-seed";
import { seedPanelsFromScript } from "../lettering/studio-script-to-panels-seed";
import { deidentifyInternalDraftText } from "./fresh-ideas-quality-ecosystem";
import {
  MAX_MOBILE_BALLOON_CHARS,
  type FreshIdeasThreeCutStoryboardPacket,
} from "./fresh-ideas-storyboard-seed-packet";
import { evaluateStoryboardScrollPreflight } from "./fresh-ideas-storyboard-scroll-preflight";
import { stagePendingMotionTimelineSeed } from "./fresh-ideas-timeline-audio-bridge";
import { StudioStoryboardKonvaLayersView } from "./StudioStoryboardKonvaLayersView";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

type StoryboardPreviewMode = "cards" | "scroll-375" | "canvas-layers";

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

  // 인라인 편집된 최신 scriptText와 컷별 화자 앵커 프리셋을 반영해 실시간 720px Konva 말풍선·합창 다중 꼬리 기하를 재계산
  const liveCanvasSeed = useMemo(() => {
    const effectiveScript = privacyMaskEnabled
      ? deidentifyInternalDraftText(packet.scriptText)
      : packet.scriptText;
    return seedPanelsFromScript(effectiveScript, {
      pageIdPrefix: `conti-${packet.packetId}`,
      canvasWidth: 720,
      cutsPerPage: packet.cutCountOption,
      speakerAnchorPresetByCut: speakerPresetByCut,
    });
  }, [
    packet.cutCountOption,
    packet.packetId,
    packet.scriptText,
    privacyMaskEnabled,
    speakerPresetByCut,
  ]);

  const localizedPreviewResult = useMemo(() => {
    if (previewLocale === "ko") return null;
    return reflowAndSnapPagesForLocale(liveCanvasSeed.pages, {
      locale: previewLocale,
      jaTategaki: previewLocale === "ja",
      canvasWidth: 720,
      simulateExpansionWhenUntranslated: true,
    });
  }, [liveCanvasSeed.pages, previewLocale]);

  const activePages = localizedPreviewResult ? localizedPreviewResult.pages : liveCanvasSeed.pages;

  const handleStageToStoryEditor = () => {
    const effectiveScript = applyMask(packet.scriptText);
    const staged = stagePendingStudioScriptSeed({
      packetId: packet.packetId,
      sourceLabelKo: `${packet.sourceTitleKo} (${packet.lensIndexTag} · ${packet.v3LensAngleKo})`,
      scriptText: effectiveScript,
      cutCount: liveCanvasSeed.totalCutCount,
      dialogueCount: liveCanvasSeed.totalDialogueCount,
      speakerAnchorPresetByCut: speakerPresetByCut,
      locale: previewLocale,
      jaTategaki: previewLocale === "ja",
      cutCountOption: packet.cutCountOption,
    });
    const localeSuffix =
      previewLocale !== "ko"
        ? ` · ${previewLocale.toUpperCase()}${previewLocale === "ja" ? "(세로쓰기)" : ""} 리플로우 보존`
        : "";
    const msg = `스토리 에디터 주입 예약 완료 (${staged.cutCount}컷 프레임 · Konva 꼬리 스냅 말풍선 ${staged.dialogueCount}개${localeSuffix})`;
    setStageNoticeKo(msg);
    onCopyStoryboardScript?.(effectiveScript);
  };

  const handleStageToMotionTimeline = () => {
    const effectivePacket: FreshIdeasThreeCutStoryboardPacket = privacyMaskEnabled
      ? {
          ...packet,
          sourceTitleKo: applyMask(packet.sourceTitleKo),
          scriptText: applyMask(packet.scriptText),
          cuts: packet.cuts.map((cut) => ({
            ...cut,
            dialogueDraftKo: applyMask(cut.dialogueDraftKo),
          })),
        }
      : packet;
    const staged = stagePendingMotionTimelineSeed(effectivePacket);
    setStageNoticeKo(
      `모션웹툰·사운드트랙 타임라인 전송 예약 완료 (${staged.episode.cuts.length}컷 · 총 ${staged.totalDurationSeconds}초 · SRT 자막 포함)`,
    );
  };

  const firstPage = activePages[0];
  const firstPageCanvasH = liveCanvasSeed.pages[0]?.canvasH ?? 1280;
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

        <div className="flex flex-wrap items-center gap-1.5">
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
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-stage-motion-timeline-btn"
            onClick={handleStageToMotionTimeline}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg ${MOTION_BTN}`}
          >
            <Film size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span>모션웹툰·사운드트랙 타임라인으로 보내기</span>
          </button>
        </div>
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
        <div
          data-testid="fresh-ideas-mode-a-scroll-simulator"
          className="mx-auto flex w-full max-w-[375px] flex-col rounded-xl border border-line bg-panel p-3"
        >
          {scrollPreflight.items.map((item, idx) => {
            const sourceCut = packet.cuts[idx]!;
            return (
              <div key={item.cutNumber} className="flex flex-col">
                <article
                  data-testid={`fresh-ideas-scroll-cut-${item.cutNumber}`}
                  className="flex flex-col gap-2 rounded-lg border border-line bg-card p-3"
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums">
                    <span className="font-medium text-fg">
                      컷 {item.cutNumber} · {item.beatRoleKo} ({item.cameraShotCode})
                    </span>
                    <span className={item.safeZonePassed ? "text-good" : "text-warn"}>
                      말풍선 면적 {item.bubbleAreaRatioPct}%
                    </span>
                  </div>
                  <p className="text-xs leading-4 text-fg-3">{sourceCut.compositionKo}</p>
                  <div
                    data-testid={`fresh-ideas-optical-balloon-${item.cutNumber}`}
                    className="self-start whitespace-pre-line rounded-xl border border-accent/40 bg-raised px-3 py-2 text-xs leading-5 text-fg"
                  >
                    {item.opticalLinesKo.join("\n")}
                  </div>
                  <p className="font-mono text-xs text-fg-3">조명 · {sourceCut.lightingHintKo}</p>
                </article>
                <div
                  data-testid={`fresh-ideas-scroll-gutter-${item.cutNumber}`}
                  className="my-1.5 flex items-center justify-between rounded border border-dashed border-line px-2.5 py-1 font-mono text-xs tabular-nums text-fg-3"
                >
                  <span>
                    여백 {item.gutterAfterPx}px · {item.gutterReasonKo}
                  </span>
                  <span>체류 {item.dwellSeconds}초</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {viewMode === "canvas-layers" && firstPage && (
        <StudioStoryboardKonvaLayersView
          disabled={disabled}
          firstPageCanvasH={firstPageCanvasH}
          frameElements={frameElements}
          dialogueElements={dialogueElements}
          bindings={liveCanvasSeed.bindings}
          previewLocale={previewLocale}
          onChangePreviewLocale={setPreviewLocale}
          localizedPreviewResult={localizedPreviewResult}
          speakerPresetByCut={speakerPresetByCut}
          onSelectSpeakerPreset={(cutNumber, preset) =>
            setSpeakerPresetByCut((prev) => ({ ...prev, [cutNumber]: preset }))
          }
        />
      )}
    </div>
  );
}
