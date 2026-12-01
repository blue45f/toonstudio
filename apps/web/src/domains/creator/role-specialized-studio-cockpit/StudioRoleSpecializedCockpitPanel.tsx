/**
 * Calm Atelier 순수 OKLCH 5대 직군 특화 스튜디오 콕핏 패널.
 *
 * - 5대 직군 스위처(글 작가 · 보조 작가 · PD/편집자 · 식자/현지화 · 배경/3D)
 * - 직군별 5~7개 핵심 액션만 노출해 인지 부하를 낮춤
 * - 순수 oklch(...) 마감 번다운 차트 SVG & 회차 간 복선 인과 그래프 SVG
 * - 순수 OKLCH 의미 토큰·명시적 전환 속성·무상태 메모리 실행·min-h-11·[word-break:keep-all] 준수
 */

import { useId, useMemo, useState, type ReactElement } from "react";

import {
  AssistantColoristTabView,
  Bg3dArtistTabView,
  ForeshadowCausalitySvg,
  LettererLocalizerTabView,
  PdBurndownChartSvg,
} from "./CockpitRoleSubViews";
import {
  COCKPIT_OKLCH_TOKENS,
  DEFAULT_COCKPIT_AUTHORITATIVE_NOW_MS,
  DEMO_WATERMARK_SIGNING_SECRET,
  createDefaultRoleCockpitWorkspace,
} from "./cockpit-default-workspace";
import {
  compileProductionCreditsAndPayout,
  evaluateMultiTitlePdDashboard,
  issueWatermarkedReviewSession,
  verifyWatermarkedReviewSession,
  type VerifyWatermarkedReviewSessionResult,
} from "./pd-review-watermark-and-credits";
import {
  STUDIO_ROLE_PROFILES,
  STUDIO_SPECIALIZED_ROLE_IDS,
  formatOklchColor,
  type LocalizationTargetLocale,
  type StudioSpecializedRoleId,
} from "./role-cockpit-types";
import {
  analyzeForeshadowCausalityGraph,
  auditLetteringAndBg3dHandoff,
  buildAssistantStyleAssistPlan,
  simulateScriptToBalloonSync,
} from "./writer-and-assistant-workflows";

export interface StudioRoleSpecializedCockpitPanelProps {
  readonly initialRole?: StudioSpecializedRoleId;
  readonly authoritativeNowMs?: number;
  readonly className?: string;
  readonly onRoleChange?: (role: StudioSpecializedRoleId) => void;
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const ACTION_TRANSITION =
  "transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none enabled:active:scale-[0.98]";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold [word-break:keep-all] ${ACTION_TRANSITION} ${FOCUS_RING}`;

/** 5대 비-메인작가 직군 전용 협업·검수 스튜디오 콕핏 패널. */
export function StudioRoleSpecializedCockpitPanel(
  props: StudioRoleSpecializedCockpitPanelProps,
): ReactElement {
  const {
    initialRole = "script-writer",
    authoritativeNowMs = DEFAULT_COCKPIT_AUTHORITATIVE_NOW_MS,
    className = "",
    onRoleChange,
  } = props;

  const uid = useId();
  const baseSeed = useMemo(() => createDefaultRoleCockpitWorkspace(authoritativeNowMs), [authoritativeNowMs]);

  const [activeRole, setActiveRole] = useState<StudioSpecializedRoleId>(initialRole);
  const [cut1Dialogue, setCut1Dialogue] = useState<string>(baseSeed.scriptSync.cuts[0].balloons[0].text);
  const [narrowBalloonMode, setNarrowBalloonMode] = useState<boolean>(false);
  const [extendedGutterMode, setExtendedGutterMode] = useState<boolean>(false);
  const [injectParadoxDemo, setInjectParadoxDemo] = useState<boolean>(false);

  const [applyBaseColorFix, setApplyBaseColorFix] = useState<boolean>(false);
  const [applyCelStopFix, setApplyCelStopFix] = useState<boolean>(false);
  const [applyLineWeightFix, setApplyLineWeightFix] = useState<boolean>(false);
  const [simulateOutOfScopeEdit, setSimulateOutOfScopeEdit] = useState<boolean>(false);

  const [reassignmentAccepted, setReassignmentAccepted] = useState<boolean>(false);
  const [watermarkMode, setWatermarkMode] = useState<"valid" | "tampered" | "expired">("valid");
  const [watermarkNonceIdx, setWatermarkNonceIdx] = useState<number>(1);
  const [creditsConfirmed, setCreditsConfirmed] = useState<boolean>(false);

  const [enabledLocales, setEnabledLocales] = useState<readonly LocalizationTargetLocale[]>(["en", "de", "th"]);
  const [expandedSafeBox, setExpandedSafeBox] = useState<boolean>(false);

  const [snapFov, setSnapFov] = useState<boolean>(false);
  const [snapHorizon, setSnapHorizon] = useState<boolean>(false);
  const [snapLightAzimuth, setSnapLightAzimuth] = useState<boolean>(false);
  const [wrapBoundaryTest, setWrapBoundaryTest] = useState<boolean>(false);

  const activeProfile = STUDIO_ROLE_PROFILES[activeRole];

  const handleSelectRole = (role: StudioSpecializedRoleId): void => {
    setActiveRole(role);
    onRoleChange?.(role);
  };

  const scriptSyncResult = useMemo(() => {
    const cuts = baseSeed.scriptSync.cuts.map((cut, idx) => ({
      ...cut,
      gutterAfterPx: extendedGutterMode ? cut.gutterAfterPx + 140 : cut.gutterAfterPx,
      balloons: cut.balloons.map((balloon, bIdx) => ({
        ...balloon,
        text: idx === 0 && bIdx === 0 ? cut1Dialogue : balloon.text,
        boxWidthPx: narrowBalloonMode ? Math.max(136, balloon.boxWidthPx - 70) : balloon.boxWidthPx,
      })),
    }));
    return simulateScriptToBalloonSync({ ...baseSeed.scriptSync, cuts });
  }, [baseSeed.scriptSync, cut1Dialogue, extendedGutterMode, narrowBalloonMode]);

  const foreshadowResult = useMemo(() => {
    const nodes = injectParadoxDemo
      ? [
          ...baseSeed.foreshadow.nodes,
          {
            id: "fs-paradox-demo",
            title: "조기 해독 모순",
            episodeNumber: 1,
            cutIndex: 5,
            kind: "payoff" as const,
            targetPlantId: "fs-clock-key",
            summary: "복선 제시(2화) 이전에 회수가 배치된 오류 예시.",
          },
        ]
      : baseSeed.foreshadow.nodes;
    return analyzeForeshadowCausalityGraph({ ...baseSeed.foreshadow, nodes });
  }, [baseSeed.foreshadow, injectParadoxDemo]);

  const assistantStyleResult = useMemo(() => {
    const anchor = baseSeed.assistantStyle.mainArtistAnchor;
    const baseSubs = baseSeed.assistantStyle.submissions.map((sub) => {
      if (sub.panelId !== "cut-02") return sub;
      return {
        ...sub,
        appliedBaseColor: applyBaseColorFix ? anchor.accentBase : sub.appliedBaseColor,
        appliedShadowColor: applyBaseColorFix
          ? {
              l: Math.max(0.05, anchor.accentBase.l - anchor.shadowLuminanceDropRatio),
              c: anchor.accentBase.c + anchor.shadowChromaShift,
              h: anchor.accentBase.h,
            }
          : sub.appliedShadowColor,
        observedCelStops: applyCelStopFix ? anchor.celShadowStops : sub.observedCelStops,
        observedLineWidthPx: applyLineWeightFix ? anchor.lineWidthPx : sub.observedLineWidthPx,
      };
    });
    const submissions = simulateOutOfScopeEdit
      ? [
          ...baseSubs,
          {
            panelId: "cut-99-unassigned",
            roleSlot: "skin" as const,
            appliedBaseColor: anchor.skinBase,
            appliedShadowColor: { l: 0.7, c: 0.05, h: 58 },
            observedCelStops: 2,
            observedLineWidthPx: 2.4,
          },
        ]
      : baseSubs;
    return buildAssistantStyleAssistPlan({ ...baseSeed.assistantStyle, submissions });
  }, [applyBaseColorFix, applyCelStopFix, applyLineWeightFix, baseSeed.assistantStyle, simulateOutOfScopeEdit]);

  const pdDashboardResult = useMemo(
    () => evaluateMultiTitlePdDashboard(baseSeed.pdDashboard),
    [baseSeed.pdDashboard],
  );

  const watermarkVerify: VerifyWatermarkedReviewSessionResult = useMemo(() => {
    const issued = issueWatermarkedReviewSession({
      issuerId: "pd-soojin",
      issuerRole: "studio-pd",
      sessionId: `rev-sess-${watermarkNonceIdx}`,
      titleId: "title-clockwork",
      episodeId: "ep-014",
      recipientId: "ext-publisher-09",
      recipientLabel: "외부 플랫폼 담당자",
      nonce: `nonce-clockwork-${watermarkNonceIdx}`,
      authoritativeIssuedAtMs: authoritativeNowMs,
      ttlSeconds: 3600,
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
    });
    const candidateToken =
      watermarkMode === "tampered" ? { ...issued, signature: `0000${issued.signature.slice(4)}` } : issued;
    const verifyNowMs =
      watermarkMode === "expired" ? authoritativeNowMs + 3700 * 1000 : authoritativeNowMs + 120 * 1000;

    return verifyWatermarkedReviewSession({
      token: candidateToken,
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
      authoritativeNowMs: verifyNowMs,
      expectedTitleId: "title-clockwork",
      expectedEpisodeId: "ep-014",
      expectedRecipientId: "ext-publisher-09",
      revokedSessionIds: [],
    });
  }, [authoritativeNowMs, watermarkMode, watermarkNonceIdx]);

  const creditsResult = useMemo(
    () => compileProductionCreditsAndPayout(baseSeed.productionCredits),
    [baseSeed.productionCredits],
  );

  const handoffResult = useMemo(() => {
    const activeLocales: readonly LocalizationTargetLocale[] =
      enabledLocales.length > 0 ? enabledLocales : ["en"];
    const letteringChecks = baseSeed.handoff.letteringChecks.map((check) => ({
      ...check,
      boxHeightPx: expandedSafeBox ? check.boxHeightPx + 96 : check.boxHeightPx,
      targetLocales: activeLocales,
    }));
    const anchor = baseSeed.handoff.bg3dSceneAnchor;
    const bg3dCutShots = baseSeed.handoff.bg3dCutShots.map((shot, idx) =>
      idx !== 1
        ? shot
        : {
            ...shot,
            cameraFovDeg: snapFov ? anchor.referenceFovDeg : shot.cameraFovDeg,
            horizonRatio: snapHorizon ? anchor.referenceHorizonRatio : shot.horizonRatio,
            lightAzimuthDeg: snapLightAzimuth
              ? anchor.referenceLightAzimuthDeg
              : wrapBoundaryTest
                ? 5
                : shot.lightAzimuthDeg,
          },
    );
    return auditLetteringAndBg3dHandoff({ ...baseSeed.handoff, letteringChecks, bg3dCutShots });
  }, [baseSeed.handoff, enabledLocales, expandedSafeBox, snapFov, snapHorizon, snapLightAzimuth, wrapBoundaryTest]);

  const toggleLocale = (locale: LocalizationTargetLocale): void => {
    setEnabledLocales((prev) =>
      prev.includes(locale)
        ? prev.length === 1
          ? prev
          : prev.filter((item) => item !== locale)
        : [...prev, locale],
    );
  };

  const dialogueInputId = `${uid}-writer-dialogue`;

  return (
    <section
      data-testid="role-specialized-studio-cockpit"
      aria-label="5대 직군 특화 스튜디오 협업·검수 콕핏"
      className={`rounded-2xl border border-line bg-canvas p-4 text-fg shadow-sm ${className}`}
      style={{
        backgroundColor: COCKPIT_OKLCH_TOKENS.canvasBg,
        borderColor: COCKPIT_OKLCH_TOKENS.borderSoft,
        color: COCKPIT_OKLCH_TOKENS.inkPrimary,
      }}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
        <div className="space-y-1">
          <h2 className="text-base font-bold tracking-tight [text-wrap:balance] [word-break:keep-all]">
            직군별 특화 스튜디오 콕핏
          </h2>
          <p className="text-xs [word-break:keep-all]" style={{ color: COCKPIT_OKLCH_TOKENS.inkMuted }}>
            {activeProfile.summaryKo}
          </p>
        </div>
        <span
          className="inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold tabular-nums [word-break:keep-all]"
          style={{
            backgroundColor: formatOklchColor(activeProfile.surfaceTintOklch),
            color: formatOklchColor(activeProfile.accentOklch),
            border: `1px solid ${formatOklchColor(activeProfile.accentOklch, 0.3)}`,
          }}
        >
          {`활성 직군: ${activeProfile.labelKo}`}
        </span>
      </header>

      <div
        role="tablist"
        aria-label="스튜디오 협업 직군 전환"
        className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5"
      >
        {STUDIO_SPECIALIZED_ROLE_IDS.map((roleId) => {
          const profile = STUDIO_ROLE_PROFILES[roleId];
          const isSelected = roleId === activeRole;
          return (
            <button
              key={roleId}
              type="button"
              role="tab"
              id={`${uid}-tab-${roleId}`}
              aria-selected={isSelected}
              aria-controls={`${uid}-panel-${roleId}`}
              data-testid={`role-tab-${roleId}`}
              onClick={() => handleSelectRole(roleId)}
              className={BTN_BASE}
              style={{
                backgroundColor: isSelected
                  ? formatOklchColor(profile.accentOklch)
                  : COCKPIT_OKLCH_TOKENS.cardBg,
                color: isSelected ? COCKPIT_OKLCH_TOKENS.cardBg : COCKPIT_OKLCH_TOKENS.inkPrimary,
                border: `1px solid ${isSelected ? formatOklchColor(profile.accentOklch) : COCKPIT_OKLCH_TOKENS.borderSoft}`,
              }}
            >
              {profile.shortLabelKo}
            </button>
          );
        })}
      </div>

      {activeRole === "script-writer" && (
        <div
          role="tabpanel"
          id={`${uid}-panel-script-writer`}
          aria-labelledby={`${uid}-tab-script-writer`}
          data-testid="role-panel-script-writer"
          className="mt-4 grid gap-3 md:grid-cols-2"
        >
          <div
            className="space-y-2.5 rounded-xl border p-3"
            style={{ backgroundColor: COCKPIT_OKLCH_TOKENS.cardBg, borderColor: COCKPIT_OKLCH_TOKENS.borderSoft }}
          >
            <label htmlFor={dialogueInputId} className="block text-xs font-semibold [word-break:keep-all]">
              1컷 핵심 대사 편집 (실시간 말풍선 수용량 반영)
            </label>
            <textarea
              id={dialogueInputId}
              data-testid="writer-dialogue-input"
              data-role-action="true"
              rows={3}
              value={cut1Dialogue}
              onChange={(event) => setCut1Dialogue(event.target.value)}
              className={`min-h-11 w-full rounded-lg border px-3 py-2 text-sm [word-break:keep-all] ${FOCUS_RING}`}
              style={{ backgroundColor: COCKPIT_OKLCH_TOKENS.canvasBg, borderColor: COCKPIT_OKLCH_TOKENS.borderStrong }}
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-role-action="true"
                onClick={() => setNarrowBalloonMode((prev) => !prev)}
                className={BTN_BASE}
                style={{
                  backgroundColor: narrowBalloonMode ? COCKPIT_OKLCH_TOKENS.warnSoft : COCKPIT_OKLCH_TOKENS.panelBg,
                  border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
                }}
              >
                {narrowBalloonMode ? "표준 말풍선 폭 복귀" : "좁은 말풍선(150px) 검사"}
              </button>
              <button
                type="button"
                data-role-action="true"
                onClick={() => setExtendedGutterMode((prev) => !prev)}
                className={BTN_BASE}
                style={{
                  backgroundColor: extendedGutterMode ? COCKPIT_OKLCH_TOKENS.forestSoft : COCKPIT_OKLCH_TOKENS.panelBg,
                  border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
                }}
              >
                {extendedGutterMode ? "기본 컷 간격 복귀" : "여운 컷 간격 확장"}
              </button>
              <button
                type="button"
                data-role-action="true"
                onClick={() => setInjectParadoxDemo((prev) => !prev)}
                className={BTN_BASE}
                style={{
                  backgroundColor: injectParadoxDemo ? COCKPIT_OKLCH_TOKENS.dangerSoft : COCKPIT_OKLCH_TOKENS.panelBg,
                  border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
                }}
              >
                {injectParadoxDemo ? "시간 역전 모순 해제" : "복선 시간 역전 점검"}
              </button>
              <button
                type="button"
                data-role-action="true"
                onClick={() => {
                  setCut1Dialogue(baseSeed.scriptSync.cuts[0].balloons[0].text);
                  setNarrowBalloonMode(false);
                  setExtendedGutterMode(false);
                  setInjectParadoxDemo(false);
                }}
                className={BTN_BASE}
                style={{
                  backgroundColor: COCKPIT_OKLCH_TOKENS.cardBg,
                  border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderSoft}`,
                }}
              >
                대사 초기화
              </button>
            </div>
            <dl className="grid grid-cols-3 gap-2 pt-1 text-xs tabular-nums">
              <div className="rounded-lg p-2" style={{ backgroundColor: COCKPIT_OKLCH_TOKENS.panelBg }}>
                <dt style={{ color: COCKPIT_OKLCH_TOKENS.inkMuted }}>오버플로 말풍선</dt>
                <dd data-testid="writer-overflow-count" className="font-bold">{`${scriptSyncResult.overflowBalloonCount}건`}</dd>
              </div>
              <div className="rounded-lg p-2" style={{ backgroundColor: COCKPIT_OKLCH_TOKENS.panelBg }}>
                <dt style={{ color: COCKPIT_OKLCH_TOKENS.inkMuted }}>호흡 점수</dt>
                <dd className="font-bold">{`${scriptSyncResult.pacing.overallPacingScore}점`}</dd>
              </div>
              <div className="rounded-lg p-2" style={{ backgroundColor: COCKPIT_OKLCH_TOKENS.panelBg }}>
                <dt style={{ color: COCKPIT_OKLCH_TOKENS.inkMuted }}>리듬 진단</dt>
                <dd className="font-bold [word-break:keep-all]">{scriptSyncResult.pacing.rhythmProfileKo}</dd>
              </div>
            </dl>
          </div>
          <div
            className="space-y-2 rounded-xl border p-3"
            style={{ backgroundColor: COCKPIT_OKLCH_TOKENS.cardBg, borderColor: COCKPIT_OKLCH_TOKENS.borderSoft }}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold [word-break:keep-all]">복선 회수 인과 그래프</span>
              <span className="tabular-nums" style={{ color: COCKPIT_OKLCH_TOKENS.inkMuted }}>
                {`회수율 ${foreshadowResult.resolutionRatePct}% · 모순 ${foreshadowResult.paradoxNodeIds.length}건`}
              </span>
            </div>
            <ForeshadowCausalitySvg result={foreshadowResult} />
          </div>
        </div>
      )}

      {activeRole === "assistant-colorist" && (
        <AssistantColoristTabView
          panelId={`${uid}-panel-assistant-colorist`}
          tabId={`${uid}-tab-assistant-colorist`}
          result={assistantStyleResult}
          applyBaseColorFix={applyBaseColorFix}
          applyCelStopFix={applyCelStopFix}
          applyLineWeightFix={applyLineWeightFix}
          simulateOutOfScopeEdit={simulateOutOfScopeEdit}
          onToggleBaseColorFix={() => setApplyBaseColorFix((prev) => !prev)}
          onToggleCelStopFix={() => setApplyCelStopFix((prev) => !prev)}
          onToggleLineWeightFix={() => setApplyLineWeightFix((prev) => !prev)}
          onToggleOutOfScopeEdit={() => setSimulateOutOfScopeEdit((prev) => !prev)}
          onReset={() => {
            setApplyBaseColorFix(false);
            setApplyCelStopFix(false);
            setApplyLineWeightFix(false);
            setSimulateOutOfScopeEdit(false);
          }}
        />
      )}

      {activeRole === "studio-pd" && (
        <div
          role="tabpanel"
          id={`${uid}-panel-studio-pd`}
          aria-labelledby={`${uid}-tab-studio-pd`}
          data-testid="role-panel-studio-pd"
          className="mt-4 space-y-4"
        >
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-role-action="true"
              onClick={() => setReassignmentAccepted((prev) => !prev)}
              className={BTN_BASE}
              style={{
                backgroundColor: reassignmentAccepted ? COCKPIT_OKLCH_TOKENS.goodSoft : COCKPIT_OKLCH_TOKENS.cardBg,
                border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
              }}
            >
              {reassignmentAccepted ? "병목 작업 재할당 승인됨" : "병목 작업 재할당 승인"}
            </button>
            <button
              type="button"
              data-role-action="true"
              onClick={() => {
                setWatermarkMode("valid");
                setWatermarkNonceIdx((prev) => prev + 1);
              }}
              className={BTN_BASE}
              style={{ backgroundColor: COCKPIT_OKLCH_TOKENS.forestPrimary, color: COCKPIT_OKLCH_TOKENS.cardBg }}
            >
              워터마크 검수 세션 재발급
            </button>
            <button
              type="button"
              data-role-action="true"
              onClick={() => setWatermarkMode("tampered")}
              className={BTN_BASE}
              style={{
                backgroundColor: watermarkMode === "tampered" ? COCKPIT_OKLCH_TOKENS.dangerSoft : COCKPIT_OKLCH_TOKENS.cardBg,
                border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
              }}
            >
              서명 위변조 차단 검증
            </button>
            <button
              type="button"
              data-role-action="true"
              onClick={() => setWatermarkMode("expired")}
              className={BTN_BASE}
              style={{
                backgroundColor: watermarkMode === "expired" ? COCKPIT_OKLCH_TOKENS.warnSoft : COCKPIT_OKLCH_TOKENS.cardBg,
                border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
              }}
            >
              만료 시각 차단 검증
            </button>
            <button
              type="button"
              data-role-action="true"
              onClick={() => setCreditsConfirmed((prev) => !prev)}
              className={BTN_BASE}
              style={{
                backgroundColor: creditsConfirmed ? COCKPIT_OKLCH_TOKENS.goodSoft : COCKPIT_OKLCH_TOKENS.cardBg,
                border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
              }}
            >
              {creditsConfirmed ? "엔딩 크레딧·정산 확정됨" : "WAL 기여도 정산 확정"}
            </button>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div
              className="space-y-2 rounded-xl border p-3"
              style={{ backgroundColor: COCKPIT_OKLCH_TOKENS.cardBg, borderColor: COCKPIT_OKLCH_TOKENS.borderSoft }}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">멀티-타이틀 마감 번다운</span>
                <span className="tabular-nums" style={{ color: COCKPIT_OKLCH_TOKENS.inkMuted }}>
                  {`위험 작품 ${pdDashboardResult.criticalTitleCount}건 · 재할당 제안 ${pdDashboardResult.reassignmentSuggestions.length}건`}
                </span>
              </div>
              <PdBurndownChartSvg dashboard={pdDashboardResult} />
            </div>
            <div
              className="space-y-2 rounded-xl border p-3 text-xs"
              style={{ backgroundColor: COCKPIT_OKLCH_TOKENS.cardBg, borderColor: COCKPIT_OKLCH_TOKENS.borderSoft }}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold">외부 스트리밍 워터마크 게이트</span>
                <span
                  data-testid="pd-watermark-status"
                  className="rounded-full px-2.5 py-0.5 font-semibold"
                  style={{
                    backgroundColor: watermarkVerify.valid ? COCKPIT_OKLCH_TOKENS.goodSoft : COCKPIT_OKLCH_TOKENS.dangerSoft,
                    color: watermarkVerify.valid ? COCKPIT_OKLCH_TOKENS.goodInk : COCKPIT_OKLCH_TOKENS.dangerInk,
                  }}
                >
                  {watermarkVerify.reasonCode}
                </span>
              </div>
              <p className="[word-break:keep-all]" style={{ color: COCKPIT_OKLCH_TOKENS.inkMuted }}>
                {watermarkVerify.reasonKo}
              </p>
              <div className="rounded-lg p-2 tabular-nums" style={{ backgroundColor: COCKPIT_OKLCH_TOKENS.panelBg }}>
                <p className="font-semibold">
                  {`기여도 합계 ${creditsResult.totalSharePercent.toFixed(2)}% · 정산액 ${creditsResult.totalAllocatedPayoutKrw.toLocaleString("ko-KR")}원`}
                </p>
                <p className="mt-1 truncate" style={{ color: COCKPIT_OKLCH_TOKENS.inkMuted }}>
                  {`로컬 무결성 HMAC-SHA256: ${creditsResult.localIntegrityDigestSha256.slice(0, 20)}…`}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeRole === "letterer-localizer" && (
        <LettererLocalizerTabView
          panelId={`${uid}-panel-letterer-localizer`}
          tabId={`${uid}-tab-letterer-localizer`}
          result={handoffResult}
          enabledLocales={enabledLocales}
          expandedSafeBox={expandedSafeBox}
          onToggleLocale={toggleLocale}
          onToggleExpandedSafeBox={() => setExpandedSafeBox((prev) => !prev)}
          onReset={() => {
            setEnabledLocales(["en", "de", "th"]);
            setExpandedSafeBox(false);
          }}
        />
      )}

      {activeRole === "bg3d-artist" && (
        <Bg3dArtistTabView
          panelId={`${uid}-panel-bg3d-artist`}
          tabId={`${uid}-tab-bg3d-artist`}
          result={handoffResult}
          snapFov={snapFov}
          snapHorizon={snapHorizon}
          snapLightAzimuth={snapLightAzimuth}
          wrapBoundaryTest={wrapBoundaryTest}
          onToggleSnapFov={() => setSnapFov((prev) => !prev)}
          onToggleSnapHorizon={() => setSnapHorizon((prev) => !prev)}
          onToggleSnapLightAzimuth={() => setSnapLightAzimuth((prev) => !prev)}
          onToggleWrapBoundary={() => setWrapBoundaryTest((prev) => !prev)}
          onReset={() => {
            setSnapFov(false);
            setSnapHorizon(false);
            setSnapLightAzimuth(false);
            setWrapBoundaryTest(false);
          }}
        />
      )}
    </section>
  );
}
