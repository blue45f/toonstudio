/**
 * 작화 지시 9가지. 대본 글을 AI에 보내 그릴 때 따를 지시를 받는다.
 * 실행 전에는 대본 앞부분에 정해진 규칙을 적용한 기본값을 보여 주고, 무엇을 보고 있는지는 StudioAssistResultSource가 늘 알린다.
 */

import {
  Box,
  Brush,
  Clapperboard,
  Hand,
  Layers,
  LayoutGrid,
  MessageSquare,
  Pencil,
  Swords,
  UserRound,
  Wand2,
} from "lucide-react";
import { useMemo, useState } from "react";

import { cn } from "@/shared/lib/utils";

import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { studioStandardBlendModeLabel } from "../workspace/standard-blend";
import {
  buildLocal3dHandHeadPoseAndLtRig,
  buildLocalActionWeaponMotionArcSmearLock,
  buildLocalBackgroundPerspectivePropScaleLock,
  buildLocalSakugaMotionAndFacialMatrix,
  buildLocalScreenplayBeatAndLoraLock,
  buildLocalSketchToLineartLayerSplit,
  buildLocalSpeechBubbleTailOcclusionLock,
  buildLocalStyleTransferAndRelighting,
  buildLocalTurnaroundOrthographicSheetLock,
  runAssist3dHandHeadPoseAndLtRigDirector,
  runAssistActionWeaponMotionArcDirector,
  runAssistBackgroundPerspectivePropScaleDirector,
  runAssistSakugaMotionAndFacialMatrixDirector,
  runAssistScreenplayBeatAndLoraLockBridge,
  runAssistSketchToLineartLayerSplitter,
  runAssistSpeechBubbleTailOcclusionDirector,
  runAssistStyleTransferAndRelightingDirector,
  runAssistTurnaroundOrthographicSheetDirector,
  WEBTOON_STYLE_PRESETS,
  type Assist3dHandHeadRigReport,
  type AssistActionWeaponMotionArcReport,
  type AssistBackgroundPerspectiveReport,
  type AssistSakugaMotionReport,
  type AssistScreenplayLoraBridgeReport,
  type AssistSketchToLineartReport,
  type AssistSpeechBubbleTailOcclusionReport,
  type AssistStyleTransferReport,
  type AssistTurnaroundOrthographicReport,
  type WebtoonStyleTransferPresetId,
} from "./assist/assist-competitor-full-suite";
import type { WebtoonProductionAssistInput } from "./assist/assist-webtoon-production-schemas";
import { DIRECTION_CARD_CLASS, StudioAssistDirectionSection } from "./StudioAssistDirectionSection";
import { StudioAssistResultSource } from "./StudioAssistResultSource";
import { StudioPhase6EcosystemSuitePanel } from "./StudioEcosystemSuitePanel";
import { StudioRea15PlatformsWorkbenchPanel } from "./StudioRea15PlatformsWorkbenchPanel";
import { useAssistTemplateRun, type AssistRunStatus } from "./use-assist-template-run";

export type CompetitorSuiteTabId =
  | "aid-lineart-splitter"
  | "komiko-style-relighting"
  | "skyreels-sakuga-motion"
  | "csp5-3d-hand-head-lt"
  | "katalist-anifusion-lora"
  | "turnaround-orthographic-sheet"
  | "background-perspective-scale"
  | "speech-bubble-tail-occlusion"
  | "action-weapon-motion-arc";

export interface StudioCompetitorFullSuitePanelProps {
  readonly assistInput: WebtoonProductionAssistInput;
  readonly onAppendDirectionLine: (line: string) => void;
}

const DIRECTION_TABS: readonly {
  readonly id: CompetitorSuiteTabId;
  readonly labelKo: string;
  readonly badgeKo: string;
}[] = [
  { id: "aid-lineart-splitter", labelKo: "선 굵기 · 레이어 나누기", badgeKo: "선화·그림자·밑색·배경" },
  { id: "komiko-style-relighting", labelKo: "화풍 · 빛 방향", badgeKo: "화풍 6가지" },
  { id: "skyreels-sakuga-motion", labelKo: "표정 · 카메라 움직임", badgeKo: "모션 웹툰과 세로 영상" },
  { id: "csp5-3d-hand-head-lt", labelKo: "손 모양 · 고개 각도", badgeKo: "3D 데생 인형 각도" },
  { id: "katalist-anifusion-lora", labelKo: "칸 나누기 · 같은 인물 유지", badgeKo: "컷마다 칸 모양" },
  { id: "turnaround-orthographic-sheet", labelKo: "인물 시트 5방향", badgeKo: "정면·옆·뒤 기준선" },
  { id: "background-perspective-scale", labelKo: "배경 원근 · 발 위치", badgeKo: "지평선과 렌즈" },
  { id: "speech-bubble-tail-occlusion", labelKo: "말풍선 · 효과음 자리", badgeKo: "얼굴 가리지 않기" },
  { id: "action-weapon-motion-arc", labelKo: "액션 동작 4단계", badgeKo: "준비부터 여운까지" },
];

const LAYER_LABEL: Readonly<Record<AssistSketchToLineartReport["layers"][number]["layerCode"], string>> = {
  lineart: "선화",
  shadow: "그림자",
  "flat-color": "밑색",
  background: "배경",
};

type StyleCut = AssistStyleTransferReport["cutDirectives"][number];

const LIGHT_SIDE_LABEL: Readonly<Record<StyleCut["lightSide"], string>> = {
  front: "앞",
  "front-right": "오른쪽 앞",
  right: "오른쪽",
  "back-right": "오른쪽 뒤",
  back: "뒤",
  "back-left": "왼쪽 뒤",
  left: "왼쪽",
  "front-left": "왼쪽 앞",
};

const LIGHT_HEIGHT_LABEL: Readonly<Record<StyleCut["lightHeight"], string>> = {
  above: "위에서",
  "eye-level": "눈높이에서",
  below: "아래에서",
};

const CAMERA_MOVE_LABEL: Readonly<Record<AssistSakugaMotionReport["keyframes"][number]["cameraMove"], string>> = {
  "push-in": "천천히 다가가기",
  "whip-pan": "옆으로 빠르게 넘기기",
  "layer-drift": "인물과 배경 따로 움직이기",
  "short-shake": "짧게 흔들기",
  "tilt-up": "아래에서 위로 훑기",
};

const PANEL_LAYOUT_LABEL: Readonly<
  Record<AssistScreenplayLoraBridgeReport["actionBeats"][number]["panelLayout"], string>
> = {
  "tall-single": "세로로 긴 한 칸",
  "diagonal-split": "비스듬히 나눈 칸",
  "staggered-two": "엇갈린 두 칸",
  "small-inset": "작은 표정 칸 얹기",
};

const VIEW_LABEL: Readonly<Record<AssistTurnaroundOrthographicReport["views"][number]["viewAngle"], string>> = {
  front: "정면",
  "three-quarter": "반측면",
  "left-side": "왼쪽 옆모습",
  "right-side": "오른쪽 옆모습",
  back: "뒷모습",
};

const VANISHING_POINT_LABEL: Readonly<
  Record<AssistBackgroundPerspectiveReport["cutLocks"][number]["vanishingPoints"], string>
> = { one: "1점 투시", two: "2점 투시", three: "3점 투시" };

type BubbleCut = AssistSpeechBubbleTailOcclusionReport["cutBubbleLocks"][number];

const BUBBLE_PLACE_LABEL: Readonly<Record<BubbleCut["bubblePlace"], string>> = {
  "top-left": "왼쪽 위",
  "top-right": "오른쪽 위",
  "bottom-left": "왼쪽 아래",
  "bottom-right": "오른쪽 아래",
};

const SFX_PLACE_LABEL: Readonly<Record<BubbleCut["sfxPlace"], string>> = {
  "behind-character": "인물 뒤",
  "front-corner": "화면 앞쪽 구석",
};

const ACTION_PHASE_LABEL: Readonly<Record<AssistActionWeaponMotionArcReport["cutArcs"][number]["actionPhase"], string>> = {
  windup: "준비",
  swing: "휘두르기",
  impact: "맞는 순간",
  "follow-through": "여운",
};

function describeHeadTurn(rig: Assist3dHandHeadRigReport["cutRigs"][number]): string {
  const turns = [
    rig.headPitchDeg ? `${rig.headPitchDeg > 0 ? "위로" : "아래로"} ${Math.abs(rig.headPitchDeg)}°` : "",
    rig.headYawDeg ? `${rig.headYawDeg > 0 ? "오른쪽으로" : "왼쪽으로"} ${Math.abs(rig.headYawDeg)}°` : "",
    rig.headRollDeg ? `${rig.headRollDeg > 0 ? "시계 방향으로" : "시계 반대 방향으로"} ${Math.abs(rig.headRollDeg)}°` : "",
  ].filter(Boolean);
  return turns.length > 0 ? turns.join(", ") : "정면";
}

/** 고른 화풍까지 입력으로 다뤄, 화풍만 바꿔도 앞서 받은 결과가 바뀌기 전 것이라고 알린다. */
type StyleInput = WebtoonProductionAssistInput & { readonly stylePreset: WebtoonStyleTransferPresetId };

function buildStyleTemplate({ stylePreset, ...input }: StyleInput) {
  return buildLocalStyleTransferAndRelighting(input, stylePreset);
}

function runStyleDirector({ stylePreset, ...input }: StyleInput) {
  return runAssistStyleTransferAndRelightingDirector(input, { preferredPreset: stylePreset });
}

export function StudioCompetitorFullSuitePanel({
  assistInput,
  onAppendDirectionLine,
}: StudioCompetitorFullSuitePanelProps) {
  const [activeTab, setActiveTab] = useState<CompetitorSuiteTabId>("aid-lineart-splitter");
  const [stylePreset, setStylePreset] = useState<WebtoonStyleTransferPresetId>("rofan-watercolor-glow");
  const [isRunning, setIsRunning] = useState(false);
  const styleInput = useMemo<StyleInput>(() => ({ ...assistInput, stylePreset }), [assistInput, stylePreset]);

  const lineart = useAssistTemplateRun(
    assistInput,
    buildLocalSketchToLineartLayerSplit,
    runAssistSketchToLineartLayerSplitter,
  );
  const style = useAssistTemplateRun(styleInput, buildStyleTemplate, runStyleDirector);
  const motion = useAssistTemplateRun(
    assistInput,
    buildLocalSakugaMotionAndFacialMatrix,
    runAssistSakugaMotionAndFacialMatrixDirector,
  );
  const pose = useAssistTemplateRun(
    assistInput,
    buildLocal3dHandHeadPoseAndLtRig,
    runAssist3dHandHeadPoseAndLtRigDirector,
  );
  const panels = useAssistTemplateRun(
    assistInput,
    buildLocalScreenplayBeatAndLoraLock,
    runAssistScreenplayBeatAndLoraLockBridge,
  );
  const sheet = useAssistTemplateRun(
    assistInput,
    buildLocalTurnaroundOrthographicSheetLock,
    runAssistTurnaroundOrthographicSheetDirector,
  );
  const background = useAssistTemplateRun(
    assistInput,
    buildLocalBackgroundPerspectivePropScaleLock,
    runAssistBackgroundPerspectivePropScaleDirector,
  );
  const lettering = useAssistTemplateRun(
    assistInput,
    buildLocalSpeechBubbleTailOcclusionLock,
    runAssistSpeechBubbleTailOcclusionDirector,
  );
  const action = useAssistTemplateRun(
    assistInput,
    buildLocalActionWeaponMotionArcSmearLock,
    runAssistActionWeaponMotionArcDirector,
  );

  const runs = {
    "aid-lineart-splitter": lineart,
    "komiko-style-relighting": style,
    "skyreels-sakuga-motion": motion,
    "csp5-3d-hand-head-lt": pose,
    "katalist-anifusion-lora": panels,
    "turnaround-orthographic-sheet": sheet,
    "background-perspective-scale": background,
    "speech-bubble-tail-occlusion": lettering,
    "action-weapon-motion-arc": action,
  } as const satisfies Record<CompetitorSuiteTabId, AssistRunStatus>;
  const activeRun = runs[activeTab];
  const scriptIsEmpty = !assistInput.scriptText?.trim();
  const motionSeconds = motion.report.keyframes.reduce((total, frame) => total + frame.durationSec, 0);

  async function handleRunActiveTab() {
    if (isRunning) return;
    setIsRunning(true);
    try {
      await activeRun.run();
    } finally {
      setIsRunning(false);
    }
  }

  return (
    <div
      data-testid="studio-competitor-full-suite-panel"
      className="flex flex-col gap-2 rounded-lg border border-line bg-card p-2.5 text-xs"
    >
      <div data-testid="competitor-suite-directions" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
            <Pencil className="size-3.5 text-accent" aria-hidden="true" />
            작화 지시 9가지
          </span>
          <button
            type="button"
            data-testid="run-claude-competitor-suite-btn"
            disabled={isRunning || scriptIsEmpty}
            onClick={() => void handleRunActiveTab()}
            className={cn(
              "inline-flex min-h-11 items-center gap-1 rounded border border-accent/40 bg-accent/15 px-2.5 py-1 text-xs font-semibold text-accent hover:bg-accent/25 disabled:opacity-50",
              STUDIO_EASE,
              STUDIO_FOCUS_RING,
            )}
          >
            <Wand2 className="size-3" aria-hidden="true" />
            {isRunning ? "AI가 쓰는 중…" : "내 대본으로 AI 실행"}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
          {DIRECTION_TABS.map((tab) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isSelected}
                data-testid={`competitor-suite-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "flex min-h-11 flex-col items-start gap-0.5 rounded border px-2 py-1 text-left [word-break:keep-all]",
                  isSelected
                    ? "border-accent bg-accent/15 text-fg"
                    : "border-line bg-card/60 text-fg-2 hover:bg-card",
                  STUDIO_EASE,
                  STUDIO_FOCUS_RING,
                )}
              >
                <span className="text-xs font-semibold leading-tight">{tab.labelKo}</span>
                <span className="text-xs text-fg-3">{tab.badgeKo}</span>
              </button>
            );
          })}
        </div>

        <StudioAssistResultSource
          status={activeRun}
          template="script-rules"
          scriptIsEmpty={scriptIsEmpty}
          testId="competitor-suite-result-source"
        />

        {activeTab === "aid-lineart-splitter" ? (
          <StudioAssistDirectionSection
            icon={Layers}
            title="선 굵기와 레이어"
            linePrefix="선 굵기와 레이어"
            summary={lineart.report.lineArtSummaryKo}
            onAppend={onAppendDirectionLine}
          >
            {lineart.report.layers.map((layer) => (
              <div key={layer.layerCode} className={DIRECTION_CARD_CLASS}>
                <div className="font-semibold text-fg">
                  {LAYER_LABEL[layer.layerCode]} 레이어 · {studioStandardBlendModeLabel(layer.blendMode)} {layer.opacityPct}%
                </div>
                <div className="text-fg-3">{layer.guideKo}</div>
              </div>
            ))}
            {lineart.report.cutSpecs.map((spec, index) => (
              <div key={`${spec.cutNumber}-${index}`} className={DIRECTION_CARD_CLASS}>
                <div className="font-semibold text-fg">
                  #{spec.cutNumber}컷 · 바깥선 {spec.outerStrokePx}px, 안쪽 선 {spec.innerStrokePx}px
                </div>
                <div className="text-fg-3">{spec.lineTipKo}</div>
              </div>
            ))}
            <p className="text-fg-3 sm:col-span-2">
              선 굵기는 폭 800px 캔버스 기준이에요. 캔버스가 두 배로 넓으면 굵기도 두 배로 잡아 주세요.
            </p>
          </StudioAssistDirectionSection>
        ) : null}

        {activeTab === "komiko-style-relighting" ? (
          <>
            <label className="flex flex-wrap items-center gap-2 text-xs font-medium text-fg-2">
              화풍
              <select
                data-testid="komiko-style-preset-select"
                value={stylePreset}
                onChange={(event) => setStylePreset(event.target.value as WebtoonStyleTransferPresetId)}
                className={cn("min-h-11 rounded border border-line bg-card px-2 text-xs text-fg", STUDIO_FOCUS_RING)}
              >
                {Object.entries(WEBTOON_STYLE_PRESETS).map(([id, preset]) => (
                  <option key={id} value={id}>
                    {preset.labelKo}
                  </option>
                ))}
              </select>
            </label>
            <StudioAssistDirectionSection
              icon={Brush}
              title="화풍과 빛 방향"
              linePrefix="화풍과 빛"
              summary={style.report.styleSummaryKo}
              onAppend={onAppendDirectionLine}
            >
              {style.report.cutDirectives.map((cut, index) => (
                <div key={`${cut.cutNumber}-${index}`} className={DIRECTION_CARD_CLASS}>
                  <div className="font-semibold text-fg">
                    #{cut.cutNumber}컷 · 빛은 {LIGHT_SIDE_LABEL[cut.lightSide]} {LIGHT_HEIGHT_LABEL[cut.lightHeight]}
                    {cut.colorTemperatureKelvin === null ? null : ` · ${cut.colorTemperatureKelvin}K`}
                  </div>
                  <div className="text-fg-2">{cut.paintTipKo}</div>
                  <div className="flex flex-wrap gap-x-2 text-fg-3">
                    {cut.paletteHexes.map((hex) => (
                      <span key={hex} className="inline-flex items-center gap-1">
                        <span
                          aria-hidden="true"
                          className="size-3 rounded-full border border-line"
                          style={{ backgroundColor: hex }}
                        />
                        {hex}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
              {style.report.characterKeepRuleKo ? (
                <p className="text-fg-2 sm:col-span-2">{style.report.characterKeepRuleKo}</p>
              ) : null}
            </StudioAssistDirectionSection>
          </>
        ) : null}

        {activeTab === "skyreels-sakuga-motion" ? (
          <StudioAssistDirectionSection
            icon={Clapperboard}
            title="표정과 카메라 움직임"
            linePrefix="표정과 움직임"
            summary={motion.report.motionSummaryKo}
            onAppend={onAppendDirectionLine}
          >
            {motion.report.keyframes.map((frame, index) => (
              <div key={`${frame.cutNumber}-${index}`} className={DIRECTION_CARD_CLASS}>
                <div className="font-semibold text-fg">
                  #{frame.cutNumber}컷 · {CAMERA_MOVE_LABEL[frame.cameraMove]} · {frame.durationSec}초
                </div>
                <div className="text-fg-2">{frame.expressionTipKo}</div>
                <div className="text-fg-3">{frame.verticalCropTipKo}</div>
              </div>
            ))}
            <p className="text-fg-3 sm:col-span-2">
              {motion.report.keyframes.length}컷을 이으면 {Math.round(motionSeconds * 10) / 10}초예요.
            </p>
          </StudioAssistDirectionSection>
        ) : null}

        {activeTab === "csp5-3d-hand-head-lt" ? (
          <StudioAssistDirectionSection
            icon={Hand}
            title="손 모양과 고개 각도"
            linePrefix="손과 고개"
            summary={pose.report.poseSummaryKo}
            onAppend={onAppendDirectionLine}
          >
            {pose.report.cutRigs.map((rig, index) => (
              <div key={`${rig.cutNumber}-${index}`} className={DIRECTION_CARD_CLASS}>
                <div className="font-semibold text-fg">
                  #{rig.cutNumber}컷 · 고개 {describeHeadTurn(rig)}
                </div>
                <div className="text-fg-2">{rig.handTipKo}</div>
                <div className="text-fg-3">
                  {rig.drawingTipKo}
                  {rig.foreshorteningRatio > 1
                    ? ` 카메라에 가까운 손발은 ${rig.foreshorteningRatio}배쯤 크게 그려 주세요.`
                    : null}
                </div>
              </div>
            ))}
          </StudioAssistDirectionSection>
        ) : null}

        {activeTab === "katalist-anifusion-lora" ? (
          <StudioAssistDirectionSection
            icon={LayoutGrid}
            title="칸 나누기와 같은 인물 유지"
            linePrefix="칸 나누기"
            summary={panels.report.panelSummaryKo}
            onAppend={onAppendDirectionLine}
          >
            {panels.report.actionBeats.map((beat, index) => (
              <div key={`${beat.cutNumber}-${index}`} className={DIRECTION_CARD_CLASS}>
                <div className="font-semibold text-fg">
                  #{beat.cutNumber}컷 · {PANEL_LAYOUT_LABEL[beat.panelLayout]}
                </div>
                <div className="text-fg-2">{beat.beatSummaryKo}</div>
                <div className="text-fg-3">{beat.keepSameTipKo}</div>
              </div>
            ))}
          </StudioAssistDirectionSection>
        ) : null}

        {activeTab === "turnaround-orthographic-sheet" ? (
          <StudioAssistDirectionSection
            icon={UserRound}
            title={`인물 시트 5방향 · ${sheet.report.characterName}`}
            linePrefix="인물 시트"
            summary={sheet.report.turnaroundSummaryKo}
            onAppend={onAppendDirectionLine}
          >
            {sheet.report.views.map((view) => (
              <div key={view.viewAngle} className={DIRECTION_CARD_CLASS}>
                <div className="font-semibold text-fg">
                  {VIEW_LABEL[view.viewAngle]} · {view.headToBodyRatio}등신 ·{" "}
                  {view.viewAngle.endsWith("-side") ? "몸통 두께" : "어깨너비"}는 머리 높이의 {view.shoulderWidthHeadUnits}배
                </div>
                <div className="text-fg-2">{view.drawingTipKo}</div>
                <div className="text-fg-3">
                  보이는 곳: {view.visibleFeaturesKo} / 가려지는 곳: {view.hiddenFeaturesKo}
                </div>
                <div className="text-fg-3">
                  눈높이 {view.eyeLineYRatioPct}%, 골반 {view.pelvisLineYRatioPct}% (정수리 0%, 발끝 100%)
                </div>
              </div>
            ))}
          </StudioAssistDirectionSection>
        ) : null}

        {activeTab === "background-perspective-scale" ? (
          <StudioAssistDirectionSection
            icon={Box}
            title="배경 원근과 발 위치"
            linePrefix="배경 원근"
            summary={background.report.perspectiveSummaryKo}
            onAppend={onAppendDirectionLine}
          >
            {background.report.cutLocks.map((lock, index) => (
              <div key={`${lock.cutNumber}-${index}`} className={DIRECTION_CARD_CLASS}>
                <div className="font-semibold text-fg">
                  #{lock.cutNumber}컷 · {VANISHING_POINT_LABEL[lock.vanishingPoints]} · 렌즈 {lock.lensMm}mm
                </div>
                <div className="text-fg-2">지평선은 화면 위에서 {lock.horizonLineYRatioPct}% 내려온 곳에 두세요.</div>
                <div className="text-fg-3">{lock.groundTipKo}</div>
                {lock.scaleTipKo ? <div className="text-fg-3">{lock.scaleTipKo}</div> : null}
              </div>
            ))}
          </StudioAssistDirectionSection>
        ) : null}

        {activeTab === "speech-bubble-tail-occlusion" ? (
          <StudioAssistDirectionSection
            icon={MessageSquare}
            title="말풍선과 효과음 자리"
            linePrefix="말풍선 자리"
            summary={lettering.report.letteringSummaryKo}
            onAppend={onAppendDirectionLine}
          >
            {lettering.report.cutBubbleLocks.map((lock, index) => (
              <div key={`${lock.cutNumber}-${index}`} className={DIRECTION_CARD_CLASS}>
                <div className="font-semibold text-fg">
                  #{lock.cutNumber}컷{" "}
                  {lock.speakerName
                    ? `${lock.speakerName} · 말풍선 ${BUBBLE_PLACE_LABEL[lock.bubblePlace]}`
                    : "화자 없음"}
                </div>
                <div className="text-fg-2">{lock.placementTipKo}</div>
                <div className="text-fg-3">효과음 자리: {SFX_PLACE_LABEL[lock.sfxPlace]}</div>
              </div>
            ))}
          </StudioAssistDirectionSection>
        ) : null}

        {activeTab === "action-weapon-motion-arc" ? (
          <StudioAssistDirectionSection
            icon={Swords}
            title="액션 동작 4단계"
            linePrefix="액션 동작"
            summary={action.report.actionSummaryKo}
            onAppend={onAppendDirectionLine}
          >
            {action.report.cutArcs.map((arc, index) => (
              <div key={`${arc.cutNumber}-${index}`} className={DIRECTION_CARD_CLASS}>
                <div className="font-semibold text-fg">
                  {action.live ? `#${arc.cutNumber}컷 · ` : null}
                  {ACTION_PHASE_LABEL[arc.actionPhase]}
                  {arc.smearStretchRatio > 1 ? ` · 잔상 ${arc.smearStretchRatio}배` : null}
                </div>
                <div className="text-fg-2">힘의 방향: {arc.directionKo}</div>
                <div className="text-fg-3">{arc.motionTipKo}</div>
              </div>
            ))}
            {action.live ? null : (
              <p className="text-fg-3 sm:col-span-2">
                액션 장면을 네 컷으로 나눌 때의 기본값이에요. 대본에 액션이 없으면 건너뛰어도 돼요.
              </p>
            )}
          </StudioAssistDirectionSection>
        ) : null}
      </div>

      <StudioPhase6EcosystemSuitePanel
        assistInput={assistInput}
        onAppendDirectionLine={onAppendDirectionLine}
      />

      <StudioRea15PlatformsWorkbenchPanel
        assistInput={assistInput}
        onAppendDirectionLine={onAppendDirectionLine}
      />
    </div>
  );
}
