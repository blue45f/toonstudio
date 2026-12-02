/**
 * 차세대 7대 검수 · 비파괴 조명 DNA · 390×844 독자 리듬 · 60컷 노선도×광장 워프 통합 작업대.
 *
 * `StudioProductionEcosystemWorkbench` 의 7번째 지연 탭으로 마운트되며
 * 엄격 크롬 위생 계약(시맨틱 OKLCH 토큰 전용 · 경량 트랜지션 · ≥44px 터치 타깃)을 준수한다.
 */

import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ExternalLink,
  Layers,
  RefreshCw,
  Route,
  ScanEye,
  Sliders,
  SunMedium,
  Wrench,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import Link from "@/shared/navigation/router-link";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import {
  LIGHTING_DNA_LOOKBOOK_PRESETS,
  buildLightingDnaCssAndShaderUniforms,
  getLightingDnaPreset,
  syncLightingDnaAcrossEpisode,
  type EpisodeLightingCutSample,
  type LightingDnaPresetId,
} from "./studio-lighting-dna-lookbook";
import {
  EPISODE_SUBWAY_STATIONS,
  buildEpisodeSubwayRadar,
  reprojectLinkedInkAnchors,
  type LinkedInkAnchorInput,
  type SubwayRadarCutInput,
} from "./studio-linked-ink-and-subway-radar";
import {
  analyzeMobileReaderRhythm,
  type ReaderRhythmCutInput,
  type ReaderRhythmStatus,
} from "./studio-reader-rhythm-analyzer";
import {
  applyOneTapQaFix,
  buildTrialReceiptDiffSync,
  computePixelAndEdgeDiffHeatmap,
  runCutFourAxisQaAudit,
  type CutQaInput,
  type TrialReceiptDecisionKind,
} from "./studio-visual-qa-diff-engine";

type WorkbenchSubTabId = "qa-diff" | "lighting-anchors" | "rhythm-radar";

const BTN_PRIMARY =
  "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-on-accent transition-[background-color,border-color,color,transform] duration-150 enabled:hover:opacity-90 motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const BTN_SECONDARY =
  "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-medium text-fg-2 transition-[background-color,border-color,color,transform] duration-150 hover:border-accent/50 hover:text-fg motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const INITIAL_SAMPLE_CUT: CutQaInput = {
  id: "cut-07",
  cutNumber: 7,
  title: "7컷 · 옥상 추격 3D+선화 합성본",
  perspectiveDriftDeg: 4.6,
  headBodyRatioDeltaPct: 11.4,
  marginLeftPx: 20,
  marginRightPx: 24,
  dialogueTextColor: "#94a3b8",
  dialogueBgColor: "#f8fafc",
  assets: [
    { id: "asset-rooftop", name: "도심 옥상 3D 세트", license: "toonstudio-standard", verified: true },
    { id: "asset-drone", name: "초소형 드론 소품", license: "CC-BY-NC-4.0", verified: true },
  ],
};

const SAMPLE_READER_CUTS: readonly ReaderRhythmCutInput[] = Object.freeze([
  { id: "cut-01", cutNumber: 1, title: "1컷 · 골목 원경", heightPx: 520, blankSpaceAfterPx: 140, dialogueText: "비 냄새가 짙어지고 있어.", speechBubbleCount: 1, visualDensity: 0.45 },
  { id: "cut-02", cutNumber: 2, title: "2컷 · 대치 클로즈업", heightPx: 430, blankSpaceAfterPx: 44, dialogueText: "지금 옥상으로 올라가지 않으면 우리가 숨겨 둔 단서와 기록이 전부 물에 잠길 거라고 몇 번이나 말했잖아!", speechBubbleCount: 3, visualDensity: 0.85 },
  { id: "cut-03", cutNumber: 3, title: "3컷 · 침묵 호흡", heightPx: 460, blankSpaceAfterPx: 580, dialogueText: "", speechBubbleCount: 0, visualDensity: 0.25 },
  { id: "cut-04", cutNumber: 4, title: "4컷 · 계단실 절단선 경계", heightPx: 620, blankSpaceAfterPx: 140, dialogueText: "문 너머 발소리 들려?", speechBubbleCount: 1, visualDensity: 0.62 },
  { id: "cut-05", cutNumber: 5, title: "5컷 · 반전 시선", heightPx: 490, blankSpaceAfterPx: 150, dialogueText: "이미 도착해 있었구나.", speechBubbleCount: 1, visualDensity: 0.56 },
]);

const SAMPLE_60_LIGHTING_CUTS: readonly EpisodeLightingCutSample[] = Object.freeze(
  Array.from({ length: 60 }, (_, idx) => ({
    id: `cut-${String(idx + 1).padStart(2, "0")}`,
    cutNumber: idx + 1,
    meanRgb: [
      72 + ((idx * 37) % 162),
      64 + ((idx * 49) % 150),
      84 + ((idx * 43) % 156),
    ] as const,
    colorTempKelvin: 3200 + ((idx * 430) % 4600),
    exposureEv: ((idx % 5) - 2) * 0.22,
  })),
);

const SAMPLE_60_SUBWAY_CUTS: readonly SubwayRadarCutInput[] = Object.freeze(
  Array.from({ length: 60 }, (_, idx) => {
    const station = EPISODE_SUBWAY_STATIONS[idx % 6]!;
    return {
      id: `cut-${String(idx + 1).padStart(2, "0")}`,
      cutNumber: idx + 1,
      title: `${idx + 1}컷`,
      stationId: station.id,
      waitHours: idx === 13 || idx === 26 ? 6.8 : 1.1,
      openQaPins: idx === 6 || idx === 38 ? 2 : 0,
      lockedByReview: idx === 51,
      assigneeName: idx % 3 === 0 ? "하윤(선화)" : idx % 3 === 1 ? "민서(채색)" : "도현(3D)",
    };
  }),
);

const SAMPLE_INK_ANCHORS: readonly LinkedInkAnchorInput[] = Object.freeze([
  { id: "anchor-hero-ink", kind: "stroke", screenX: 380, screenY: 280, depthZ: 3.6, labelKo: "주인공 외곽 선화" },
  { id: "anchor-bubble-top", kind: "bubble", screenX: 520, screenY: 165, depthZ: 2.9, labelKo: "핵심 대사 말풍선" },
  { id: "anchor-rail-pin", kind: "pin", screenX: 250, screenY: 360, depthZ: 5.2, labelKo: "난간 소실점 앵커" },
]);

function buildSampleDiffFrames(mode: "subtle" | "heavy"): {
  readonly before: Uint8ClampedArray;
  readonly after: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
} {
  const width = 48;
  const height = 32;
  const before = new Uint8ClampedArray(width * height * 4);
  const after = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const isChar = x >= 12 && x <= 26 && y >= 6 && y <= 25;
      before[idx] = isChar ? 42 : 242;
      before[idx + 1] = isChar ? 54 : 238;
      before[idx + 2] = isChar ? 82 : 230;
      before[idx + 3] = 255;

      const shiftX = mode === "heavy" ? 5 : 2;
      const isMovedChar = x >= 12 + shiftX && x <= 26 + shiftX && y >= 6 && y <= 25;
      const isTint = mode === "heavy" && x >= 30 && x <= 42 && y >= 10 && y <= 22;
      after[idx] = isMovedChar ? 42 : isTint ? 218 : 242;
      after[idx + 1] = isMovedChar ? 54 : isTint ? 104 : 238;
      after[idx + 2] = isMovedChar ? 82 : isTint ? 76 : 230;
      after[idx + 3] = 255;
    }
  }
  return { before, after, width, height };
}

function drawRgbaBufferToCanvas(
  canvas: HTMLCanvasElement | null,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): void {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx || typeof ctx.createImageData !== "function") return;
  const imageData = ctx.createImageData(width, height);
  imageData.data.set(rgba);
  ctx.putImageData(imageData, 0, 0);
}

function rhythmBadgeTone(status: ReaderRhythmStatus): string {
  if (status === "balanced") return "border-good/45 bg-good/10 text-good";
  if (status === "too-sparse") return "border-cool/45 bg-cool/10 text-cool";
  if (status === "crowded") return "border-warn/45 bg-warn/10 text-warn";
  return "border-bad/45 bg-bad/10 text-bad";
}

export function StudioVisualQaAndLightingWorkbenchPanel(): ReactElement {
  const bt = useBilingual("StudioVisualQaAndLightingWorkbenchPanel");
  const [activeSubTab, setActiveSubTab] = useState<WorkbenchSubTabId>("qa-diff");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // 1) 2중 히트맵 · 4축 QA · 트라이얼 Diff 상태
  const [diffMode, setDiffMode] = useState<"subtle" | "heavy">("heavy");
  const [cutState, setCutState] = useState<CutQaInput>(INITIAL_SAMPLE_CUT);
  const [trialDecision, setTrialDecision] = useState<TrialReceiptDecisionKind>("approved");
  const colorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const edgeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const heatmapResult = useMemo(() => {
    const frames = buildSampleDiffFrames(diffMode);
    return computePixelAndEdgeDiffHeatmap(frames.before, frames.after, frames.width, frames.height);
  }, [diffMode]);

  useEffect(() => {
    if (activeSubTab !== "qa-diff") return;
    drawRgbaBufferToCanvas(colorCanvasRef.current, heatmapResult.colorDiffHeatmapRgba, heatmapResult.width, heatmapResult.height);
    drawRgbaBufferToCanvas(edgeCanvasRef.current, heatmapResult.edgeDiffHeatmapRgba, heatmapResult.width, heatmapResult.height);
  }, [activeSubTab, heatmapResult]);

  const qaAudit = useMemo(() => runCutFourAxisQaAudit(cutState), [cutState]);
  const trialReceipt = useMemo(
    () =>
      buildTrialReceiptDiffSync(INITIAL_SAMPLE_CUT, cutState, {
        decision: trialDecision,
        reviewerName: "담당 PD",
      }),
    [cutState, trialDecision],
  );

  // 2) 비파괴 조명 DNA 60컷 동기화 · 3D 라이브 앵커 상태
  const [selectedPresetId, setSelectedPresetId] = useState<LightingDnaPresetId>("seoul-sunset-alley");
  const [syncApplied, setSyncApplied] = useState(false);
  const [camYawDeg, setCamYawDeg] = useState(14);
  const [camPitchDeg, setCamPitchDeg] = useState(-5);
  const [camFovDeg, setCamFovDeg] = useState(38);

  const activeDna = useMemo(() => getLightingDnaPreset(selectedPresetId), [selectedPresetId]);
  const activeShader = useMemo(() => buildLightingDnaCssAndShaderUniforms(activeDna), [activeDna]);
  const episodeSyncResult = useMemo(
    () => syncLightingDnaAcrossEpisode(activeDna, SAMPLE_60_LIGHTING_CUTS),
    [activeDna],
  );
  const reprojectedAnchors = useMemo(
    () =>
      reprojectLinkedInkAnchors(
        SAMPLE_INK_ANCHORS,
        { yawDeg: 0, pitchDeg: 0, fovDeg: 45, viewportWidth: 800, viewportHeight: 600 },
        { yawDeg: camYawDeg, pitchDeg: camPitchDeg, fovDeg: camFovDeg, viewportWidth: 800, viewportHeight: 600 },
      ),
    [camYawDeg, camPitchDeg, camFovDeg],
  );

  // 3) 390×844 독자 리듬 · 60컷 노선도 × 광장 워프
  const [selectedJumpY, setSelectedJumpY] = useState<number>(0);
  const readerRhythm = useMemo(() => analyzeMobileReaderRhythm(SAMPLE_READER_CUTS, 390, 844), []);
  const subwayRadar = useMemo(() => buildEpisodeSubwayRadar(SAMPLE_60_SUBWAY_CUTS), []);

  const subTabs: readonly { readonly id: WorkbenchSubTabId; readonly label: string }[] = [
    { id: "qa-diff", label: bt("2중 히트맵·4축 AI 검수·트라이얼 Diff", "Dual heatmap · 4-axis QA · Trial diff") },
    { id: "lighting-anchors", label: bt("조명 DNA 60컷 동기화·3D 라이브 앵커", "Lighting DNA 60-cut sync · 3D anchors") },
    { id: "rhythm-radar", label: bt("390×844 독자 리듬·60컷 노선도×광장 워프", "390×844 reader rhythm · Subway radar") },
  ];

  const handleSubTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let nextIndex: number;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (index + 1) % subTabs.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (index - 1 + subTabs.length) % subTabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = subTabs.length - 1;
    else return;
    event.preventDefault();
    const target = subTabs[nextIndex];
    if (target) {
      setActiveSubTab(target.id);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <section
      data-testid="studio-visual-qa-lighting-workbench-panel"
      aria-label={bt("비교 검수 · 조명 DNA · 독자 리듬 작업대", "Visual QA, lighting DNA and reader rhythm workbench")}
      className="flex flex-col gap-5 rounded-2xl border border-line bg-card p-4 text-xs text-fg [word-break:keep-all] sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div className="flex items-center gap-2">
          <ScanEye className="size-4 shrink-0 text-accent" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-fg [text-wrap:balance]">
            {bt("비교 검수 · 조명 DNA · 독자 리듬 & 60컷 노선도", "Visual QA · Lighting DNA · Reader Rhythm & 60-Cut Radar")}
          </h3>
        </div>
        <span className="rounded-md border border-good/45 bg-good/10 px-2.5 py-1 text-xs font-semibold tabular-nums text-good">
          {bt(`QA ${qaAudit.score}점 · 60컷 분산 -${episodeSyncResult.varianceDropPct}%`, `QA ${qaAudit.score} · Variance -${episodeSyncResult.varianceDropPct}%`)}
        </span>
      </div>

      <div role="tablist" aria-label={bt("검수·조명·리듬 세부 작업 선택", "Select visual QA sub-view")} className="flex flex-wrap gap-2">
        {subTabs.map((tab, index) => {
          const selected = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => { tabRefs.current[index] = el; }}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              data-testid={`visual-qa-subtab-${tab.id}`}
              onClick={() => setActiveSubTab(tab.id)}
              onKeyDown={(e) => handleSubTabKeyDown(e, index)}
              className={cn(
                "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                selected ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg-2 hover:border-accent/50 hover:text-fg",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeSubTab === "qa-diff" ? (
        <div role="tabpanel" className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-line bg-panel/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-sm font-semibold text-fg">{bt("2중 픽셀·소벨 엣지 디프 히트맵", "Dual pixel & Sobel edge diff heatmap")}</strong>
              <button
                type="button"
                className={BTN_SECONDARY}
                onClick={() => setDiffMode((m) => (m === "heavy" ? "subtle" : "heavy"))}
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                {diffMode === "heavy" ? bt("미세 수정 시나리오 보기", "Preview subtle edit") : bt("강한 수정 시나리오 보기", "Preview heavy edit")}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <figure className="rounded-lg border border-line bg-card p-2">
                <canvas
                  ref={colorCanvasRef}
                  width={heatmapResult.width}
                  height={heatmapResult.height}
                  data-testid="qa-color-heatmap-canvas"
                  className="h-24 w-full rounded bg-raised object-contain"
                />
                <figcaption className="mt-1.5 text-xs text-fg-2 tabular-nums">
                  {bt("ΔE 색차 히트맵 · 최대", "Color ΔE · Max")} {heatmapResult.maxDeltaE}
                </figcaption>
              </figure>
              <figure className="rounded-lg border border-line bg-card p-2">
                <canvas
                  ref={edgeCanvasRef}
                  width={heatmapResult.width}
                  height={heatmapResult.height}
                  data-testid="qa-edge-heatmap-canvas"
                  className="h-24 w-full rounded bg-raised object-contain"
                />
                <figcaption className="mt-1.5 text-xs text-fg-2 tabular-nums">
                  {bt("3×3 소벨 엣지 디프 · 최대", "Sobel edge · Max")} {heatmapResult.maxEdgeDiff}
                </figcaption>
              </figure>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2 text-xs tabular-nums">
              <span>{bt(`변화 픽셀 ${(heatmapResult.changeRatio * 100).toFixed(1)}%`, `Changed ${(heatmapResult.changeRatio * 100).toFixed(1)}%`)}</span>
              <span>{bt(`핫스팟 ${heatmapResult.hotspots.length}곳 탐지`, `${heatmapResult.hotspots.length} hotspots`)}</span>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-line bg-panel/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-sm font-semibold text-fg">{bt("4축 AI 컷 검수 & 원탭 자동 교정", "4-axis cut QA & 1-tap fix")}</strong>
              <button
                type="button"
                className={BTN_SECONDARY}
                onClick={() => setCutState(INITIAL_SAMPLE_CUT)}
              >
                {bt("결함 샘플 복원", "Reset sample cut")}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
              <div className="rounded-lg border border-line bg-card px-2.5 py-2">
                {bt("3D 투시 오차", "3D drift")}: {cutState.perspectiveDriftDeg.toFixed(1)}°
              </div>
              <div className="rounded-lg border border-line bg-card px-2.5 py-2">
                {bt("두신비 편차", "Ratio delta")}: {cutState.headBodyRatioDeltaPct.toFixed(1)}%
              </div>
              <div className="rounded-lg border border-line bg-card px-2.5 py-2">
                {bt("800px 여백/WCAG", "800px / WCAG")}: {qaAudit.minMarginPx}px · {qaAudit.contrastRatio}:1
              </div>
              <div className="rounded-lg border border-line bg-card px-2.5 py-2">
                Rights BOM: {qaAudit.axes.rightsBomOk ? bt("상업 검증 완료", "Commercial OK") : bt("비상업/미검증 포함", "Needs fix")}
              </div>
            </div>

            {qaAudit.pins.length === 0 ? (
              <div data-testid="qa-audit-all-clear" className="flex items-center gap-2 rounded-lg border border-good/45 bg-good/10 px-3 py-2.5 text-xs font-semibold text-good">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                <span>{bt("4대 검수 축을 모두 통과해 바로 출고할 수 있어요.", "All 4 QA axes passed.")}</span>
              </div>
            ) : (
              <ul className="space-y-2">
                {qaAudit.pins.map((pin) => (
                  <li key={pin.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card p-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-fg">
                        #{pin.pinNumber} {pin.titleKo}
                      </p>
                      <p className="mt-0.5 text-fg-2">{pin.detailKo}</p>
                    </div>
                    <button
                      type="button"
                      data-testid={`qa-onetap-fix-${pin.axis}`}
                      className={BTN_PRIMARY}
                      onClick={() => setCutState((prev) => applyOneTapQaFix(prev, pin.id))}
                    >
                      <Wrench className="size-3.5" aria-hidden="true" />
                      {pin.fixActionLabelKo}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div data-testid="trial-receipt-diff-box" className="space-y-2 rounded-lg border border-line bg-card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-fg">{bt("3컷 트라이얼 SHA-256 비교 영수증", "3-cut trial SHA-256 receipt diff")}</span>
                <div className="flex flex-wrap gap-1.5">
                  {(["approved", "revision-requested", "rejected"] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      aria-pressed={trialDecision === kind}
                      onClick={() => setTrialDecision(kind)}
                      className={cn(
                        "min-h-11 min-w-11 rounded-md border px-2.5 py-1 text-xs font-semibold",
                        trialDecision === kind ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg-2",
                      )}
                    >
                      {kind === "approved" ? bt("승인", "Approve") : kind === "revision-requested" ? bt("수정 요청", "Revise") : bt("반려", "Reject")}
                    </button>
                  ))}
                </div>
              </div>
              <p className="font-mono text-xs text-fg-2 break-all tabular-nums">
                SHA-256: {trialReceipt.receiptSha256.slice(0, 24)}… · Δ{trialReceipt.scoreDelta >= 0 ? `+${trialReceipt.scoreDelta}` : trialReceipt.scoreDelta}점
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {activeSubTab === "lighting-anchors" ? (
        <div role="tabpanel" className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-line bg-panel/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SunMedium className="size-4 text-accent" aria-hidden="true" />
                <strong className="text-sm font-semibold text-fg">{bt("비파괴 조명 DNA 룩북 5종 & 60컷 동기화", "5 Lighting DNA Presets & 60-Cut Sync")}</strong>
              </div>
              <button
                type="button"
                data-testid="lighting-sync-60cuts-btn"
                className={BTN_PRIMARY}
                onClick={() => setSyncApplied(true)}
              >
                <Layers className="size-3.5" aria-hidden="true" />
                {bt("60컷 일괄 동기화", "Sync 60 cuts")}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {LIGHTING_DNA_LOOKBOOK_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={selectedPresetId === preset.id}
                  data-testid={`lighting-preset-${preset.id}`}
                  onClick={() => {
                    setSelectedPresetId(preset.id);
                    setSyncApplied(false);
                  }}
                  className={cn(
                    "min-h-11 min-w-11 rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all]",
                    selectedPresetId === preset.id ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg-2 hover:text-fg",
                  )}
                >
                  {preset.nameKo}
                </button>
              ))}
            </div>
            <div className="space-y-2 rounded-lg border border-line bg-card p-3">
              <p className="font-semibold text-fg">{activeDna.nameKo} · {activeDna.colorTempKelvin}K ({activeDna.moodTagKo})</p>
              <p className="text-fg-2">{activeDna.descriptionKo}</p>
              <div className="rounded-md border border-line bg-panel px-2.5 py-2 font-mono text-xs text-fg-2 break-all">
                CSS: {activeShader.cssFilter}
              </div>
              <div className="rounded-md border border-line bg-panel px-2.5 py-2 font-mono text-xs text-fg-2 tabular-nums">
                WebGPU Float32Array(12): [{Array.from(activeShader.shaderUniforms.slice(0, 6)).map((n) => n.toFixed(2)).join(", ")}, …]
              </div>
              <div
                data-testid="lighting-sync-variance-summary"
                className={cn(
                  "rounded-lg border px-3 py-2 text-xs font-semibold tabular-nums",
                  syncApplied ? "border-good/45 bg-good/10 text-good" : "border-line bg-panel text-fg-2",
                )}
              >
                {syncApplied
                  ? bt(
                      `60컷 색 분산 ${episodeSyncResult.beforeColorVariance} → ${episodeSyncResult.afterColorVariance} (-${episodeSyncResult.varianceDropPct}% 감소 · 원본 픽셀 무변조)`,
                      `60-cut variance ${episodeSyncResult.beforeColorVariance} → ${episodeSyncResult.afterColorVariance} (-${episodeSyncResult.varianceDropPct}%)`,
                    )
                  : bt("상단 '60컷 일괄 동기화'를 눌러 원본 무변조 색 분산 감소를 확인해 보세요.", "Press Sync 60 cuts to measure variance drop.")}
              </div>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-line bg-panel/60 p-4">
            <div className="flex items-center gap-2">
              <Camera className="size-4 text-accent" aria-hidden="true" />
              <strong className="text-sm font-semibold text-fg">{bt("3D 카메라 연동 선화·말풍선 실시간 재투영", "3D Camera Linked Ink Reprojection")}</strong>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1 rounded-lg border border-line bg-card p-2.5">
                <span className="font-semibold tabular-nums">Yaw {camYawDeg}°</span>
                <input type="range" min={-35} max={35} value={camYawDeg} onChange={(e) => setCamYawDeg(Number(e.target.value))} className="min-h-11 accent-accent" />
              </label>
              <label className="flex flex-col gap-1 rounded-lg border border-line bg-card p-2.5">
                <span className="font-semibold tabular-nums">Pitch {camPitchDeg}°</span>
                <input type="range" min={-25} max={25} value={camPitchDeg} onChange={(e) => setCamPitchDeg(Number(e.target.value))} className="min-h-11 accent-accent" />
              </label>
              <label className="flex flex-col gap-1 rounded-lg border border-line bg-card p-2.5">
                <span className="font-semibold tabular-nums">FOV {camFovDeg}°</span>
                <input type="range" min={24} max={75} value={camFovDeg} onChange={(e) => setCamFovDeg(Number(e.target.value))} className="min-h-11 accent-accent" />
              </label>
            </div>
            <ul className="space-y-2">
              {reprojectedAnchors.map((anchor) => (
                <li key={anchor.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2 tabular-nums">
                  <span className="font-semibold text-fg">{anchor.labelKo}</span>
                  <span className="font-mono text-xs text-fg-2">
                    ({anchor.screenX}, {anchor.screenY}) · Δ{anchor.driftPx}px · ×{anchor.scaleFactor}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {activeSubTab === "rhythm-radar" ? (
        <div role="tabpanel" className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-line bg-panel/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sliders className="size-4 text-accent" aria-hidden="true" />
                <strong className="text-sm font-semibold text-fg">{bt("390×844 모바일 독자 리듬 심전도", "390×844 Mobile Reader Rhythm")}</strong>
              </div>
              <span className="text-xs font-semibold text-fg-2 tabular-nums">
                {bt(`점프 Y: ${selectedJumpY}px · 예상 완독 ${readerRhythm.estimatedReadSeconds}초`, `Jump Y: ${selectedJumpY}px · ${readerRhythm.estimatedReadSeconds}s`)}
              </span>
            </div>
            <ul className="space-y-2">
              {readerRhythm.points.map((point) => (
                <li key={point.cutId} className="rounded-lg border border-line bg-card p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedJumpY(point.jumpYOffset)}
                      className="min-h-11 min-w-11 cursor-pointer rounded-md border border-line bg-panel px-2.5 py-1 text-left font-semibold text-fg hover:border-accent"
                    >
                      {point.title} <span className="text-fg-3 tabular-nums">Y={point.jumpYOffset}px</span>
                    </button>
                    <span className={cn("rounded-md border px-2 py-1 text-xs font-semibold tabular-nums", rhythmBadgeTone(point.status))}>
                      {point.statusLabelKo} · 진폭 {point.pacingAmplitude}
                    </span>
                  </div>
                  {point.issueReasonKo ? (
                    <p className="mt-1 flex items-center gap-1 text-xs text-fg-2">
                      <AlertTriangle className="size-3.5 shrink-0 text-warn" aria-hidden="true" />
                      {point.issueReasonKo}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-3 rounded-xl border border-line bg-panel/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Route className="size-4 text-accent" aria-hidden="true" />
                <strong className="text-sm font-semibold text-fg">{bt("60컷 6역 제작 노선도 × 광장 워프", "60-Cut 6-Station Radar × Plaza Warp")}</strong>
              </div>
              <span className="text-xs font-semibold text-warn tabular-nums">
                {bt(`병목 ${subwayRadar.bottleneckCount}컷 감지`, `${subwayRadar.bottleneckCount} bottlenecks`)}
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {subwayRadar.stations.map((entry) => (
                <div key={entry.station.id} className="flex flex-col justify-between gap-2 rounded-lg border border-line bg-card p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-fg">{entry.station.labelKo}</span>
                    <span className="text-xs text-fg-2 tabular-nums">
                      {entry.cutCount}컷 · 병목 {entry.bottleneckCount}
                    </span>
                  </div>
                  <Link
                    href={entry.plazaWarpHref}
                    data-testid={`plaza-warp-${entry.station.id}`}
                    className={BTN_SECONDARY}
                  >
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                    {bt("광장 해당 존 워프", "Warp to plaza")}
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
