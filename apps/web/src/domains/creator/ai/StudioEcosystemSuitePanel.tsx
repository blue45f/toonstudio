/**
 * 컷 연출 지시 10가지. 대본 글을 AI에 보내 그릴 때 따를 지시를 받는다.
 * 실행 전에는 예시 인물로 쓴 기본 템플릿을 보여 주고, 무엇을 보고 있는지는 StudioAssistResultSource가 늘 알린다.
 */

import {
  BookOpen,
  Box,
  Brush,
  Compass,
  Eye,
  Film,
  Layers,
  Palette,
  ShieldAlert,
  SlidersHorizontal,
  UserRound,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";
import {
  buildLocalAsymmetricCostumePropWoundLedgerReport,
  buildLocalCameraAxisEyelineHeightLockReport,
  buildLocalCrossCutColorScriptAlbedoLockReport,
  buildLocalGlimnaviColorHintReport,
  buildLocalMangaFlowIdentityVerificationReport,
  buildLocalMicroExpressionActingContinuityReport,
  buildLocalNovelAdaptationAndIpExpansionReport,
  buildLocalNovelAiMultiCharVibeReport,
  buildLocalSnaptoon3dEnvironmentShaderReport,
  buildLocalToonCrafterInbetweenAndStitchReport,
  runAssistAsymmetricCostumePropWoundLedgerDirector,
  runAssistCameraAxisEyelineHeightLockDirector,
  runAssistCrossCutColorScriptAlbedoLockDirector,
  runAssistGlimnaviColorHintStrokeDirector,
  runAssistMangaFlowIdentityVerificationDirector,
  runAssistMicroExpressionActingContinuityDirector,
  runAssistNovelAdaptationAndIpExpansionDirector,
  runAssistNovelAiMultiCharVibeDirector,
  runAssistSnaptoon3dEnvironmentShaderDirector,
  runAssistToonCrafterInbetweenAndStitchDirector,
  type OsmuMediaNote,
  type StoryArchetypeKind,
} from "./assist/assist-ecosystem-suite";
import type { WebtoonProductionAssistInput } from "./assist/assist-webtoon-production-schemas";
import { StudioAssistResultSource } from "./StudioAssistResultSource";
import { useAssistTemplateRun, type AssistRunStatus } from "./use-assist-template-run";

export type Phase6EcosystemTabId =
  | "novelai-multi-char-vibe"
  | "mangaflow-identity-audit"
  | "glimnavi-color-hint"
  | "snaptoon-acon3d-shader"
  | "culturetoon-osmu-adaptation"
  | "tooncrafter-krita-stitch"
  | "asymmetric-costume-wound-ledger"
  | "camera-axis-eyeline-height-lock"
  | "cross-cut-color-albedo-lock"
  | "micro-expression-acting-continuity";

export interface StudioPhase6EcosystemSuitePanelProps {
  readonly assistInput: WebtoonProductionAssistInput;
  readonly onAppendDirectionLine: (line: string) => void;
}

const PHASE6_TABS: readonly {
  readonly id: Phase6EcosystemTabId;
  readonly labelKo: string;
  readonly badgeKo: string;
}[] = [
  { id: "novelai-multi-char-vibe", labelKo: "두 인물 배치 · 화풍 참고", badgeKo: "인물 영역 나누기" },
  { id: "mangaflow-identity-audit", labelKo: "인물 외형 유지 · 말풍선 꼬리 방향", badgeKo: "컷마다 같은 인물" },
  { id: "glimnavi-color-hint", labelKo: "색 힌트 · 끊긴 선 잇기", badgeKo: "부위별 색과 레이어" },
  { id: "snaptoon-acon3d-shader", labelKo: "3D 배경 빛 · 카메라", badgeKo: "시간대별 조명" },
  { id: "culturetoon-osmu-adaptation", labelKo: "웹소설 각색 · 다른 매체로 옮기기", badgeKo: "독백을 장면으로" },
  { id: "tooncrafter-krita-stitch", labelKo: "동작 연결 · 세로 분할", badgeKo: "프레임 수와 자르는 위치" },
  { id: "asymmetric-costume-wound-ledger", labelKo: "한쪽 특징 · 무기 크기 · 부상", badgeKo: "좌우 반전 방지" },
  { id: "camera-axis-eyeline-height-lock", labelKo: "시선 방향 · 인물 키 차이", badgeKo: "마주 선 장면" },
  { id: "cross-cut-color-albedo-lock", labelKo: "피부 · 머리 · 옷 기본색", badgeKo: "컷마다 같은 색" },
  { id: "micro-expression-acting-continuity", labelKo: "표정 · 시선 이어 가기", badgeKo: "감정 흐름" },
];

const STORY_ARCHETYPE_LABEL: Readonly<Record<StoryArchetypeKind, string>> = {
  "heros-journey": "영웅의 여정",
  "regression-revenge": "회귀·복수",
  "contract-romance": "계약 로맨스",
  "dungeon-awakening": "던전·각성",
  "mystery-thriller": "미스터리·스릴러",
};

const MEDIA_FORMAT_LABEL: Readonly<Record<OsmuMediaNote["mediaFormat"], string>> = {
  "k-drama-series": "드라마",
  "ott-animation": "애니메이션",
  "audio-drama": "오디오 드라마",
  "short-form-reels": "숏폼 영상",
  "character-game": "캐릭터 게임",
};

const CARD_CLASS = "rounded border border-line bg-panel/80 p-1.5";

/** 탭 하나: 제목, 대본에 넣을 한 줄과 넣기 버튼, 컷별 카드. */
function DirectionSection({
  icon: Icon,
  title,
  linePrefix,
  summary,
  threeColumns = false,
  onAppend,
  children,
}: {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly linePrefix: string;
  readonly summary: string;
  readonly threeColumns?: boolean;
  readonly onAppend: (line: string) => void;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5 rounded border border-line bg-card/40 p-2 text-xs [word-break:keep-all]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-fg">
          <Icon className="mr-1 inline size-3 text-accent" aria-hidden="true" />
          {title}
        </span>
        <button
          type="button"
          onClick={() => onAppend(`[${linePrefix}] ${summary}`)}
          className={cn(
            "inline-flex min-h-11 shrink-0 items-center rounded border border-line bg-panel px-2 text-xs font-medium text-fg-2 hover:text-fg",
            STUDIO_EASE,
            STUDIO_FOCUS_RING,
          )}
        >
          콘티 지시문에 추가
        </button>
      </div>
      <p className="text-fg-2">{summary}</p>
      <div className={cn("grid grid-cols-1 gap-1", threeColumns ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        {children}
      </div>
    </div>
  );
}

export function StudioPhase6EcosystemSuitePanel({
  assistInput,
  onAppendDirectionLine,
}: StudioPhase6EcosystemSuitePanelProps) {
  const [activeTab, setActiveTab] = useState<Phase6EcosystemTabId>("novelai-multi-char-vibe");
  const [isRunning, setIsRunning] = useState(false);

  const placement = useAssistTemplateRun(
    assistInput,
    buildLocalNovelAiMultiCharVibeReport,
    runAssistNovelAiMultiCharVibeDirector,
  );
  const identity = useAssistTemplateRun(
    assistInput,
    buildLocalMangaFlowIdentityVerificationReport,
    runAssistMangaFlowIdentityVerificationDirector,
  );
  const colorHint = useAssistTemplateRun(
    assistInput,
    buildLocalGlimnaviColorHintReport,
    runAssistGlimnaviColorHintStrokeDirector,
  );
  const background = useAssistTemplateRun(
    assistInput,
    buildLocalSnaptoon3dEnvironmentShaderReport,
    runAssistSnaptoon3dEnvironmentShaderDirector,
  );
  const adaptation = useAssistTemplateRun(
    assistInput,
    buildLocalNovelAdaptationAndIpExpansionReport,
    runAssistNovelAdaptationAndIpExpansionDirector,
  );
  const motion = useAssistTemplateRun(
    assistInput,
    buildLocalToonCrafterInbetweenAndStitchReport,
    runAssistToonCrafterInbetweenAndStitchDirector,
  );
  const oneSided = useAssistTemplateRun(
    assistInput,
    buildLocalAsymmetricCostumePropWoundLedgerReport,
    runAssistAsymmetricCostumePropWoundLedgerDirector,
  );
  const cameraAxis = useAssistTemplateRun(
    assistInput,
    buildLocalCameraAxisEyelineHeightLockReport,
    runAssistCameraAxisEyelineHeightLockDirector,
  );
  const baseColor = useAssistTemplateRun(
    assistInput,
    buildLocalCrossCutColorScriptAlbedoLockReport,
    runAssistCrossCutColorScriptAlbedoLockDirector,
  );
  const expression = useAssistTemplateRun(
    assistInput,
    buildLocalMicroExpressionActingContinuityReport,
    runAssistMicroExpressionActingContinuityDirector,
  );

  const runs = {
    "novelai-multi-char-vibe": placement,
    "mangaflow-identity-audit": identity,
    "glimnavi-color-hint": colorHint,
    "snaptoon-acon3d-shader": background,
    "culturetoon-osmu-adaptation": adaptation,
    "tooncrafter-krita-stitch": motion,
    "asymmetric-costume-wound-ledger": oneSided,
    "camera-axis-eyeline-height-lock": cameraAxis,
    "cross-cut-color-albedo-lock": baseColor,
    "micro-expression-acting-continuity": expression,
  } as const satisfies Record<Phase6EcosystemTabId, AssistRunStatus>;
  const activeRun = runs[activeTab];

  async function handleRunCurrentEngine() {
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
      data-testid="studio-phase6-ecosystem-suite-panel"
      className="mt-2.5 flex flex-col gap-2 rounded-lg border border-line bg-panel/95 p-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <SlidersHorizontal className="size-3.5 text-accent" aria-hidden="true" />
          <span className="text-xs font-semibold text-fg">컷 연출 지시 10가지</span>
        </div>

        <button
          type="button"
          onClick={() => void handleRunCurrentEngine()}
          disabled={isRunning}
          data-testid="phase6-ecosystem-run-claude-btn"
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
        {PHASE6_TABS.map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setActiveTab(tab.id)}
              data-testid={`phase6-ecosystem-tab-${tab.id}`}
              className={cn(
                "flex min-h-11 flex-col items-start gap-0.5 rounded border px-2 py-1 text-left transition-colors [word-break:keep-all]",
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

      <StudioAssistResultSource status={activeRun} testId="phase6-ecosystem-result-source" />

      {activeTab === "novelai-multi-char-vibe" ? (
        <DirectionSection
          icon={Layers}
          title="두 인물 배치와 섞임 방지"
          linePrefix="두 인물 배치"
          summary={placement.report.sceneCompositionSummaryKo}
          onAppend={onAppendDirectionLine}
        >
          {placement.report.characterRegions.map((region) => (
            <div key={region.characterName} className={CARD_CLASS}>
              <div className="font-semibold text-fg">
                {region.characterName} ({region.roleLabelKo}) · 화면 가로{" "}
                {Math.round(region.bboxNormalized.xMin * 100)}~{Math.round(region.bboxNormalized.xMax * 100)}%
              </div>
              <div className="text-fg-3">넣을 태그: {region.positiveAppearanceTags}</div>
              <div className="text-fg-3">뺄 태그: {region.negativeBleedingGuardTags}</div>
            </div>
          ))}
        </DirectionSection>
      ) : null}

      {activeTab === "mangaflow-identity-audit" ? (
        <DirectionSection
          icon={UserRound}
          title="컷마다 같은 인물로 그리기"
          linePrefix="인물 외형 유지"
          summary={identity.report.identityGuideKo}
          threeColumns
          onAppend={onAppendDirectionLine}
        >
          {identity.report.cutAudits.map((audit) => (
            <div key={audit.cutNumber} className={CARD_CLASS}>
              <div className="font-semibold text-fg">
                #{audit.cutNumber}컷 {audit.speakerName}
              </div>
              <div className="text-fg-2">{audit.correctivePromptKo}</div>
              <div className="text-fg-3">
                말풍선({audit.balloonAnchorXY.x}, {audit.balloonAnchorXY.y}) → 입(
                {audit.speakerMouthTargetXY.x}, {audit.speakerMouthTargetXY.y})
              </div>
            </div>
          ))}
        </DirectionSection>
      ) : null}

      {activeTab === "glimnavi-color-hint" ? (
        <DirectionSection
          icon={Brush}
          title={`색 힌트로 채색하기 (끊긴 선 ${colorHint.report.closeGapTolerancePx}px까지 잇기)`}
          linePrefix="채색 힌트"
          summary={colorHint.report.humanInTheLoopGuideKo}
          onAppend={onAppendDirectionLine}
        >
          {colorHint.report.hintStrokes.map((stroke) => (
            <div key={stroke.strokeId} className={cn("flex items-center justify-between", CARD_CLASS)}>
              <div>
                <div className="font-semibold text-fg">{stroke.targetRegionLabelKo}</div>
                <div className="text-fg-3">
                  레이어: {stroke.targetLayer} · 반경 {stroke.brushRadiusPx}px
                </div>
              </div>
              <span className="rounded border border-line px-1.5 py-0.5 font-mono text-xs">{stroke.hexColor}</span>
            </div>
          ))}
        </DirectionSection>
      ) : null}

      {activeTab === "snaptoon-acon3d-shader" ? (
        <DirectionSection
          icon={Box}
          title="3D 배경의 빛과 카메라 맞추기"
          linePrefix="배경 조명"
          summary={background.report.masterEnvironmentSummaryKo}
          onAppend={onAppendDirectionLine}
        >
          {background.report.cutEnvironments.map((env) => (
            <div key={env.cutNumber} className={CARD_CLASS}>
              <div className="font-semibold text-fg">
                #{env.cutNumber}컷 배경 검색어: {env.backgroundSearchKo} ({env.timeOfDayPreset})
              </div>
              <div className="text-fg-3">
                태양광 {env.sunAzimuthDeg}°/{env.sunElevationDeg}° · 창문 빛 {env.windowGlowIntensity} · 인물 키{" "}
                {env.characterHeadHeightMatchCm}cm
              </div>
            </div>
          ))}
        </DirectionSection>
      ) : null}

      {activeTab === "culturetoon-osmu-adaptation" ? (
        <DirectionSection
          icon={BookOpen}
          title={`웹소설을 컷으로 옮기기 (${STORY_ARCHETYPE_LABEL[adaptation.report.storyArchetype]})`}
          linePrefix="각색"
          summary={adaptation.report.narrativePacingVerdictKo}
          onAppend={onAppendDirectionLine}
        >
          {adaptation.report.adaptedBeats.map((beat) => (
            <div key={beat.beatNumber} className={CARD_CLASS}>
              <div className="text-fg-3">원문: {beat.originalProseSummaryKo}</div>
              <div className="font-semibold text-fg">장면: {beat.visualShowDontTellActionKo}</div>
              <div className="text-fg-2">
                말풍선: {beat.adaptedBubbleDialogueKo} · 아래 여백 {beat.recommendedScrollGapPx.toLocaleString()}px
              </div>
            </div>
          ))}
          {adaptation.report.osmuNotes.map((note) => (
            <div key={note.mediaFormat} className={CARD_CLASS}>
              <div className="font-semibold text-fg">{MEDIA_FORMAT_LABEL[note.mediaFormat]}로 옮길 때</div>
              <div className="text-fg-2">살릴 점: {note.keySellingPointKo}</div>
              <div className="text-fg-3">손볼 점: {note.adaptationBottleneckKo}</div>
            </div>
          ))}
        </DirectionSection>
      ) : null}

      {activeTab === "tooncrafter-krita-stitch" ? (
        <DirectionSection
          icon={Film}
          title={`동작 연결과 세로 분할 (총 높이 ${motion.report.totalStitchedHeightPx.toLocaleString()}px)`}
          linePrefix="동작 연결·분할"
          summary={motion.report.productionSummaryKo}
          onAppend={onAppendDirectionLine}
        >
          {motion.report.inbetweenBridges.map((bridge) => (
            <div key={bridge.bridgeId} className={CARD_CLASS}>
              <div className="font-semibold text-fg">
                #{bridge.startKeyframeCut}→#{bridge.endKeyframeCut}컷 ({bridge.inbetweenFrameCount}프레임 ·{" "}
                {bridge.motionCurveType})
              </div>
              <div className="text-fg-3">{bridge.occlusionRepairGuideKo}</div>
            </div>
          ))}
        </DirectionSection>
      ) : null}

      {activeTab === "asymmetric-costume-wound-ledger" ? (
        <DirectionSection
          icon={ShieldAlert}
          title="한쪽에만 있는 특징과 부상 기록"
          linePrefix="한쪽 특징·부상 유지"
          summary={oneSided.report.ledgerSummaryKo}
          threeColumns
          onAppend={onAppendDirectionLine}
        >
          {oneSided.report.ledgerItems.map((item) => (
            <div key={item.itemId} className={CARD_CLASS}>
              <div className="font-semibold text-fg">
                {item.characterName} ({item.anatomicalAnchorSide}) · {item.featureCategory}
              </div>
              <div className="text-fg-2">{item.canonicalSpecKo}</div>
              <div className="text-fg-3">비례: {item.weaponToHandScaleRatio}</div>
              <div className="font-mono text-xs text-accent">{item.persistencePromptLock}</div>
            </div>
          ))}
        </DirectionSection>
      ) : null}

      {activeTab === "camera-axis-eyeline-height-lock" ? (
        <DirectionSection
          icon={Compass}
          title={`시선 방향과 키 차이 (${cameraAxis.report.canonicalHeightDeltaCm}cm)`}
          linePrefix="시선 방향·키 차이"
          summary={cameraAxis.report.spatialContinuitySummaryKo}
          onAppend={onAppendDirectionLine}
        >
          {cameraAxis.report.cutAxisAudits.map((audit) => (
            <div key={audit.cutNumber} className={CARD_CLASS}>
              <div className="font-semibold text-fg">
                #{audit.cutNumber}컷 왼쪽 {audit.leftScreenCharacter} / 오른쪽 {audit.rightScreenCharacter} · 보이는 키
                차이 {audit.heightDeltaApparentCm}cm
              </div>
              <div className="text-fg-3">{audit.spatialCorrectionGuideKo}</div>
            </div>
          ))}
        </DirectionSection>
      ) : null}

      {activeTab === "cross-cut-color-albedo-lock" ? (
        <DirectionSection
          icon={Palette}
          title="피부·머리·옷 기본색 정하기"
          linePrefix="고유색 유지"
          summary={baseColor.report.sceneLightingKelvinsSummaryKo}
          onAppend={onAppendDirectionLine}
        >
          {baseColor.report.colorLocks.map((lock, idx) => (
            <div
              key={`${lock.characterOrPropName}-${idx}`}
              className={cn("flex items-center justify-between", CARD_CLASS)}
            >
              <div>
                <div className="font-semibold text-fg">
                  {lock.characterOrPropName} · {lock.partLabelKo}
                </div>
                <div className="text-fg-3">
                  기본색 {lock.albedoBaseHex} · 그림자 {lock.shadowMultiplyHex} · 조명 {lock.lightingKelvinK}K
                </div>
              </div>
              <span className="rounded border border-line px-1.5 py-0.5 font-mono text-xs">
                {lock.renderedApparentHex}
              </span>
            </div>
          ))}
        </DirectionSection>
      ) : null}

      {activeTab === "micro-expression-acting-continuity" ? (
        <DirectionSection
          icon={Eye}
          title="표정과 시선 이어 가기"
          linePrefix="표정 이어 가기"
          summary={expression.report.actingArcSummaryKo}
          onAppend={onAppendDirectionLine}
        >
          {expression.report.microExpressionBeats.map((beat) => (
            <div key={`${beat.cutNumber}-${beat.characterName}`} className={CARD_CLASS}>
              <div className="font-semibold text-fg">
                #{beat.cutNumber}컷 {beat.characterName} · {beat.facsActionUnits}
              </div>
              <div className="text-fg-3">
                동공: {beat.pupilConstrictionLevel} · 시선: {beat.gazeTrajectoryKo}
              </div>
              <div className="font-mono text-xs text-accent">{beat.actingPromptLock}</div>
            </div>
          ))}
        </DirectionSection>
      ) : null}
    </div>
  );
}
