/**
 * StudioStoryboardCanvasBalloonPreview.tsx
 *
 * Mode A 콘티 패킷의 3대 프리뷰·주입 뷰:
 * 1) `cards`: 격자 카드 & 컷별 대사 인라인 편집(`45자` 실시간 미터)
 * 2) `scroll-375`: `375px` 모바일 세로 스크롤 S-커브 시선 유도선·이중 로브·여백(`px`) 시뮬레이터
 * 3) `canvas-layers`: `720px` Konva 2D 웹툰 캔버스 사선 프레임·컷 간 전환 브리지·조명 분위기·연출선·말풍선 +
 *    WCAG AA 명도비 자동 보정·4개 국어(`ko|en|ja|es`) 리플로우·꼬리 재스냅 프리뷰
 */
import { useMemo, useState } from "react";
import {
  Copy,
  Download,
  Film,
  GitMerge,
  Layers,
  LayoutGrid,
  Network,
  Send,
  Smartphone,
} from "lucide-react";

import type { BubbleReflowLocale } from "../lettering/multilingual-bubble-reflow-solver";
import {
  evaluatePageEyeFlow,
  optimizePageEyeFlowStagger,
} from "../lettering/studio-bubble-double-lobe-flow";
import { reflowAndSnapPagesForLocale } from "../lettering/studio-bubble-multitail-reflow-sync";
import type { SpeakerAnchorPreset } from "../lettering/studio-bubble-viewport-tail-snap";
import {
  isGutterTransitionElement,
  recommendCutGutterTransition,
  type CutGutterTransitionPresetId,
} from "../lettering/studio-cut-gutter-transition-seed";
import {
  evaluateCutAtmosphereContrast,
  isLightingAtmosphereElement,
  recommendCutLightingAtmosphere,
  type CutLightingAtmospherePresetId,
} from "../lettering/studio-cut-lighting-atmosphere-seed";
import {
  recommendCutPanelSlantAndGutter,
  type CutPanelSlantPresetId,
} from "../lettering/studio-cut-panel-slant-gutter-seed";
import {
  isKineticLinesElement,
  recommendCutKineticLinesPreset,
  type CutKineticPresetId,
} from "../lettering/studio-kinetic-lines-seed";
import { stagePendingStudioScriptSeed } from "../lettering/studio-pending-script-seed";
import { seedPanelsFromScript } from "../lettering/studio-script-to-panels-seed";
import {
  isSfxTextElement,
  recommendCutSfxCurvePreset,
} from "../lettering/studio-sfx-shot-curve-seed";
import {
  renderStoryboardCutSafeZoneGuideDataUrl,
  type BalloonSafeZoneMaskLayout,
} from "../ai/studio-comfy-balloon-safezone-mask";
import { stageStudioComfyLineartGuide } from "../ai/studio-comfy-lineart-guide-bridge";
import type { TextPathShape } from "../lettering/studio-text-path";
import { useStudioLiveCanvasBridge } from "../studio-cuttoon-editor/studio-live-canvas-bridge-context";
import { deidentifyInternalDraftText } from "./fresh-ideas-quality-ecosystem";
import {
  MAX_MOBILE_BALLOON_CHARS,
  type FreshIdeasThreeCutStoryboardPacket,
} from "./fresh-ideas-storyboard-seed-packet";
import { stagePendingScenarioGraphFromStoryboard } from "./fresh-ideas-scenario-node-bridge";
import { evaluateStoryboardScrollPreflight } from "./fresh-ideas-storyboard-scroll-preflight";
import { stagePendingMotionTimelineSeed } from "./fresh-ideas-timeline-audio-bridge";
import { countNonSpaceChars, downloadTextFileSafe } from "./storyboard-preview-helpers";
import { StoryboardVoiceAndCliffhangerBadges } from "./StoryboardVoiceAndCliffhangerBadges";
import { StudioStoryboardEyeFlowOverlay } from "./StudioStoryboardEyeFlowOverlay";
import { StudioStoryboardCutGutterTransitionBar } from "./StudioStoryboardGutterTransitionControl";
import { StudioStoryboardKonvaLayersView } from "./StudioStoryboardKonvaLayersView";
import { StudioStoryboardCutLightingBar } from "./StudioStoryboardLightingLayerControl";
import {
  StudioStoryboardCutKineticBar,
  StudioStoryboardCutSfxBar,
} from "./StudioStoryboardSfxLayerControl";
import { StudioStoryboardCutSlantBar } from "./StudioStoryboardSlantGutterControl";
import { useFreshIdeasActionAuthority } from "./use-fresh-ideas-action-authority";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

type StoryboardPreviewMode = "cards" | "scroll-375" | "canvas-layers";

export interface StudioStoryboardCanvasBalloonPreviewProps {
  readonly targetWorkId?: string;
  readonly disabled?: boolean;
  readonly packet: FreshIdeasThreeCutStoryboardPacket;
  readonly privacyMaskEnabled?: boolean;
  readonly onUpdateStoryboardCutDialogue?: (cutNumber: number, nextDialogueKo: string) => void;
  readonly onReplaceStoryboardPacket?: (
    nextPacket: FreshIdeasThreeCutStoryboardPacket,
    noticeKo?: string,
  ) => void;
  readonly onCopyStoryboardScript?: (scriptText: string) => void;
}

export function StudioStoryboardCanvasBalloonPreview({
  disabled = false,
  packet,
  privacyMaskEnabled = false,
  onUpdateStoryboardCutDialogue,
  onReplaceStoryboardPacket,
  onCopyStoryboardScript,
  targetWorkId,
}: StudioStoryboardCanvasBalloonPreviewProps) {
  const liveCanvas = useStudioLiveCanvasBridge();
  const captureAction = useFreshIdeasActionAuthority({ projectId: targetWorkId ?? liveCanvas?.projectId, disabled });
  const [viewMode, setViewMode] = useState<StoryboardPreviewMode>("cards");
  const [stageNoticeKo, setStageNoticeKo] = useState<string>("");
  const [speakerPresetByCut, setSpeakerPresetByCut] = useState<
    Readonly<Record<number, SpeakerAnchorPreset>>
  >({});
  const [previewLocale, setPreviewLocale] = useState<BubbleReflowLocale>("ko");
  const [autoDoubleLobe, setAutoDoubleLobe] = useState<boolean>(true);
  const [staggerEyeFlow, setStaggerEyeFlow] = useState<boolean>(false);
  const [autoKineticLines, setAutoKineticLines] = useState<boolean>(true);
  const [autoLightingAtmosphere, setAutoLightingAtmosphere] = useState<boolean>(true);
  const [autoPanelSlantGutter, setAutoPanelSlantGutter] = useState<boolean>(true);
  const [autoGutterTransition, setAutoGutterTransition] = useState<boolean>(true);
  const [sfxPresetByCut, setSfxPresetByCut] = useState<Record<number, string>>({});
  const [sfxShapeByCut, setSfxShapeByCut] = useState<Record<number, TextPathShape>>({});
  const [kineticPresetByCut, setKineticPresetByCut] = useState<
    Record<number, CutKineticPresetId>
  >({});
  const [lightingPresetByCut, setLightingPresetByCut] = useState<
    Record<number, CutLightingAtmospherePresetId>
  >({});
  const [slantPresetByCut, setSlantPresetByCut] = useState<
    Record<number, CutPanelSlantPresetId>
  >({});
  const [gutterTransitionByCut, setGutterTransitionByCut] = useState<
    Record<number, CutGutterTransitionPresetId>
  >({});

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

  // 인라인 편집된 최신 scriptText, 화자 프리셋, 연출선, 조명 분위기, 사선 프레임, 전환 브리지를 실시간 반영
  const liveCanvasSeed = useMemo(() => {
    const effectiveScript = privacyMaskEnabled
      ? deidentifyInternalDraftText(packet.scriptText)
      : packet.scriptText;
    return seedPanelsFromScript(effectiveScript, {
      pageIdPrefix: `conti-${packet.packetId}`,
      canvasWidth: 720,
      cutsPerPage: packet.cutCountOption,
      speakerAnchorPresetByCut: speakerPresetByCut,
      sfxPresetByCut,
      sfxShapeByCut,
      kineticPresetByCut,
      autoKineticLines,
      lightingPresetByCut,
      autoLightingAtmosphere,
      slantPresetByCut,
      autoPanelSlantGutter,
      gutterTransitionByCut,
      autoGutterTransition,
      autoMergeDoubleLobe: autoDoubleLobe,
    });
  }, [
    autoDoubleLobe,
    autoGutterTransition,
    autoKineticLines,
    autoLightingAtmosphere,
    autoPanelSlantGutter,
    gutterTransitionByCut,
    kineticPresetByCut,
    lightingPresetByCut,
    packet.cutCountOption,
    packet.packetId,
    packet.scriptText,
    privacyMaskEnabled,
    sfxPresetByCut,
    sfxShapeByCut,
    slantPresetByCut,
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
    if (!captureAction()) return;
    const effectiveScript = applyMask(packet.scriptText);
    const staged = stagePendingStudioScriptSeed({
      targetWorkId: targetWorkId ?? liveCanvas?.projectId,
      packetId: packet.packetId,
      sourceLabelKo: applyMask(
        `${packet.sourceTitleKo} (${packet.lensIndexTag} · ${packet.v3LensAngleKo})`,
      ),
      scriptText: effectiveScript,
      cutCount: liveCanvasSeed.totalCutCount,
      dialogueCount: liveCanvasSeed.totalDialogueCount,
      speakerAnchorPresetByCut: speakerPresetByCut,
      sfxPresetByCut,
      sfxShapeByCut,
      kineticPresetByCut,
      autoKineticLines,
      lightingPresetByCut,
      autoLightingAtmosphere,
      slantPresetByCut,
      autoPanelSlantGutter,
      gutterTransitionByCut,
      autoGutterTransition,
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
    if (!captureAction()) return;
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
    const staged = stagePendingMotionTimelineSeed(effectivePacket, undefined, {
      slantPresetByCut,
      autoPanelSlantGutter,
      gutterTransitionByCut,
      autoGutterTransition,
    });
    const bridgeSuffix =
      staged.transitionBridgeCount > 0
        ? ` · 전환 브리지 ${staged.transitionBridgeCount}건 · 효과음 큐 ${staged.sfxCueCount}건`
        : "";
    setStageNoticeKo(
      `모션웹툰·사운드트랙 타임라인 전송 예약 완료 (${staged.episode.cuts.length}컷 · 총 ${staged.totalDurationSeconds}초${bridgeSuffix} · SRT 자막 포함)`,
    );
  };

  const handleStageToScenarioNodeStudio = () => {
    if (!captureAction()) return;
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
    const staged = stagePendingScenarioGraphFromStoryboard(effectivePacket);
    setStageNoticeKo(
      `5단계 시나리오 노드·ComfyUI 스튜디오 전송 예약 완료 (${staged.sceneCount}개 씬 · ${staged.totalCutCount}컷 · 견인력 ${staged.averagePullScore}점)`,
    );
  };

  const handleSendSafeZoneControlNetGuide = () => {
    if (!captureAction()) return;
    const leadCut = packet.cuts[0];
    const layout: BalloonSafeZoneMaskLayout =
      packet.cutCountOption === 4 ? "dual-diagonal" : "top-right-lead";
    const rendered = renderStoryboardCutSafeZoneGuideDataUrl({
      layout,
      cameraShotCode: leadCut?.cameraShotCode,
    });
    const staged = stageStudioComfyLineartGuide({
      origin: "fresh-ideas-storyboard",
      labelKo: applyMask(`${packet.sourceTitleKo} · 말풍선 여백 가이드`),
      suggestedFileName: "storyboard_safezone_guide.png",
      dataUrl: rendered.dataUrl,
      balloonSafeZoneLayout: layout,
    });
    setStageNoticeKo(
      `말풍선 안전영역 ControlNet 가이드 전송 완료 (${staged.width}×${staged.height}px · 대사 침범 방지 여백 비움)`,
    );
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
  const atmosphereElements = useMemo(
    () => (firstPage?.elements ?? []).filter(isLightingAtmosphereElement),
    [firstPage],
  );
  const kineticElements = useMemo(
    () => (firstPage?.elements ?? []).filter(isKineticLinesElement),
    [firstPage],
  );
  const gutterTransitionElements = useMemo(
    () => (firstPage?.elements ?? []).filter(isGutterTransitionElement),
    [firstPage],
  );
  const dialogueElements = useMemo(
    () =>
      (firstPage?.elements ?? []).filter(
        (el) =>
          el.type !== "frame" &&
          !isKineticLinesElement(el) &&
          !isLightingAtmosphereElement(el) &&
          !isGutterTransitionElement(el),
      ),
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
          <StoryboardVoiceAndCliffhangerBadges
            disabled={disabled}
            packet={packet}
            privacyMaskEnabled={privacyMaskEnabled}
            onDownloadFile={(...args) => { if (captureAction()) downloadTextFileSafe(...args); }}
            onReplaceStoryboardPacket={onReplaceStoryboardPacket}
          />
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
              if (!captureAction()) return;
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
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-stage-scenario-node-btn"
            onClick={handleStageToScenarioNodeStudio}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/60 bg-panel px-3 py-1.5 text-xs font-medium text-fg hover:bg-raised ${MOTION_BTN}`}
          >
            <Network size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span>5단계 시나리오·ComfyUI 노드로 보내기</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-send-safezone-guide-btn"
            onClick={handleSendSafeZoneControlNetGuide}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg ${MOTION_BTN}`}
          >
            <Layers size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span>말풍선 여백 ControlNet 가이드</span>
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
        <StudioStoryboardEyeFlowOverlay
          cuts={packet.cuts}
          preflight={scrollPreflight}
          disabled={disabled}
        />
      )}

      {viewMode === "canvas-layers" && firstPage && (
        <StudioStoryboardKonvaLayersView
          disabled={disabled}
          firstPageCanvasH={firstPageCanvasH}
          frameElements={frameElements}
          atmosphereElements={atmosphereElements}
          kineticElements={kineticElements}
          gutterTransitionElements={gutterTransitionElements}
          dialogueElements={dialogueElements}
          bindings={liveCanvasSeed.bindings}
          renderCutExtra={(cutNumber, childDialogues) => {
            const cut = liveCanvasSeed.parsed.cuts.find((item) => item.cutNumber === cutNumber);
            const nextCut = liveCanvasSeed.parsed.cuts.find(
              (item) => item.cutNumber === cutNumber + 1,
            );
            const packetCut = packet.cuts.find((item) => item.cutNumber === cutNumber);
            const frameEl =
              frameElements.find((f) => (f.order ?? 0) === cutNumber) ??
              frameElements[cutNumber - 1];
            const primaryDialogue = cut?.dialogues.find((d) => d.kind !== "sfx");
            const nextPrimaryDialogue = nextCut?.dialogues.find((d) => d.kind !== "sfx");
            const recommendation = recommendCutSfxCurvePreset({
              directionNote: cut?.directionNote,
              actionDirectionKo: cut?.actionLines.join(" "),
              dialogueText: cut?.dialogues.map(({ text }) => text).join(" "),
            });
            const kineticRecommendation = recommendCutKineticLinesPreset({
              directionNote: cut?.directionNote,
              actionDirectionKo: cut?.actionLines.join(" "),
              dialogueKind: primaryDialogue?.kind,
              dialogueText: cut?.dialogues.map(({ text }) => text).join(" "),
            });
            const lightingRecommendation = recommendCutLightingAtmosphere({
              cameraShotCode: packetCut?.cameraShotCode,
              lightingHintKo: packetCut?.lightingHintKo,
              directionNote: cut?.directionNote,
              actionDirectionKo: cut?.actionLines.join(" "),
              dialogueKind: primaryDialogue?.kind,
              dialogueText: cut?.dialogues.map(({ text }) => text).join(" "),
            });
            const slantRecommendation = recommendCutPanelSlantAndGutter({
              cutNumber,
              totalCuts: liveCanvasSeed.totalCutCount,
              cameraShotCode: packetCut?.cameraShotCode,
              compositionKo: packetCut?.compositionKo,
              beatRoleKo: packetCut?.beatRoleKo,
              directionNote: cut?.directionNote,
              actionDirectionKo: cut?.actionLines.join(" "),
              dialogueKind: primaryDialogue?.kind,
              dialogueText: cut?.dialogues.map(({ text }) => text).join(" "),
            });
            const transitionRecommendation = recommendCutGutterTransition({
              cutNumber,
              totalCuts: liveCanvasSeed.totalCutCount,
              beatRoleKo: packetCut?.beatRoleKo,
              lightingHintKo: packetCut?.lightingHintKo,
              directionNote: cut?.directionNote,
              actionDirectionKo: cut?.actionLines.join(" "),
              dialogueKind: primaryDialogue?.kind,
              dialogueText: cut?.dialogues.map(({ text }) => text).join(" "),
              nextDirectionNote: nextCut?.directionNote,
              nextDialogueKind: nextPrimaryDialogue?.kind,
            });
            const effectiveKineticPreset: CutKineticPresetId =
              kineticPresetByCut[cutNumber] ??
              (autoKineticLines ? kineticRecommendation.presetId : "none");
            const effectiveLightingPreset: CutLightingAtmospherePresetId =
              lightingPresetByCut[cutNumber] ??
              (autoLightingAtmosphere ? lightingRecommendation.presetId : "none");
            const effectiveSlantPreset: CutPanelSlantPresetId =
              slantPresetByCut[cutNumber] ??
              (autoPanelSlantGutter ? slantRecommendation.presetId : "rect");
            const effectiveTransitionPreset: CutGutterTransitionPresetId =
              gutterTransitionByCut[cutNumber] ??
              (autoGutterTransition ? transitionRecommendation.presetId : "none");
            const effectiveGutterPx =
              frameEl?.gutterAfterPx ??
              (autoPanelSlantGutter ? slantRecommendation.gutterAfterPx : 220);
            const contrastReport = evaluateCutAtmosphereContrast({
              frame: {
                x: frameEl?.x ?? 48,
                y: frameEl?.y ?? 120,
                width: frameEl?.width ?? 624,
                height: frameEl?.height ?? 560,
              },
              presetId: effectiveLightingPreset,
              elements: firstPage.elements,
              frameElementId: frameEl?.id ?? "",
            });

            return (
              <div className="flex flex-col gap-1.5">
                <StudioStoryboardCutSfxBar
                  cutNumber={cutNumber}
                  recommendation={recommendation}
                  disabled={disabled}
                  hasScriptEffect={childDialogues.some(isSfxTextElement)}
                  selectedPresetId={sfxPresetByCut[cutNumber]}
                  selectedShape={sfxShapeByCut[cutNumber] ?? recommendation.textPath.shape}
                  onSelectPreset={(preset) =>
                    setSfxPresetByCut((prev) => {
                      const next = { ...prev };
                      if (preset) next[cutNumber] = preset;
                      else delete next[cutNumber];
                      return next;
                    })
                  }
                  onSelectShape={(shape) =>
                    setSfxShapeByCut((prev) => ({ ...prev, [cutNumber]: shape }))
                  }
                />
                <StudioStoryboardCutKineticBar
                  cutNumber={cutNumber}
                  recommendation={kineticRecommendation}
                  effectivePresetId={effectiveKineticPreset}
                  disabled={disabled}
                  onSelectPreset={(preset) =>
                    setKineticPresetByCut((prev) => ({ ...prev, [cutNumber]: preset }))
                  }
                />
                <StudioStoryboardCutLightingBar
                  cutNumber={cutNumber}
                  recommendation={lightingRecommendation}
                  effectivePresetId={effectiveLightingPreset}
                  contrastReport={contrastReport}
                  disabled={disabled}
                  onSelectPreset={(preset) =>
                    setLightingPresetByCut((prev) => ({ ...prev, [cutNumber]: preset }))
                  }
                />
                <StudioStoryboardCutSlantBar
                  cutNumber={cutNumber}
                  recommendation={slantRecommendation}
                  effectivePresetId={effectiveSlantPreset}
                  effectiveGutterPx={effectiveGutterPx}
                  disabled={disabled}
                  onSelectPreset={(preset) =>
                    setSlantPresetByCut((prev) => ({ ...prev, [cutNumber]: preset }))
                  }
                />
                <StudioStoryboardCutGutterTransitionBar
                  cutNumber={cutNumber}
                  recommendation={transitionRecommendation}
                  effectivePresetId={effectiveTransitionPreset}
                  disabled={disabled}
                  onSelectPreset={(preset) =>
                    setGutterTransitionByCut((prev) => ({ ...prev, [cutNumber]: preset }))
                  }
                />
              </div>
            );
          }}
          previewLocale={previewLocale}
          onChangePreviewLocale={setPreviewLocale}
          localizedPreviewResult={localizedPreviewResult}
          speakerPresetByCut={speakerPresetByCut}
          onSelectSpeakerPreset={(cutNumber, preset) =>
            setSpeakerPresetByCut((prev) => ({ ...prev, [cutNumber]: preset }))
          }
          autoDoubleLobe={autoDoubleLobe}
          onToggleAutoDoubleLobe={() => setAutoDoubleLobe((prev) => !prev)}
          staggerEyeFlow={staggerEyeFlow}
          onToggleStaggerEyeFlow={() => setStaggerEyeFlow((prev) => !prev)}
          autoKineticLines={autoKineticLines}
          onToggleAutoKineticLines={() => setAutoKineticLines((prev) => !prev)}
          autoLightingAtmosphere={autoLightingAtmosphere}
          onToggleAutoLightingAtmosphere={() => setAutoLightingAtmosphere((prev) => !prev)}
          autoPanelSlantGutter={autoPanelSlantGutter}
          onToggleAutoPanelSlantGutter={() => setAutoPanelSlantGutter((prev) => !prev)}
          autoGutterTransition={autoGutterTransition}
          onToggleAutoGutterTransition={() => setAutoGutterTransition((prev) => !prev)}
          canvasEyeFlow={canvasEyeFlow}
        />
      )}
    </div>
  );
}
