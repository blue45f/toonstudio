/**
 * 5대 직군 스튜디오 콕핏용 순수 OKLCH 시각화 SVG(복선 인과 그래프 · 마감 번다운) 및
 * 보조 작가 · 식자/현지화 · 배경/3D 직군 탭 뷰 컴포넌트.
 */

import type { ReactElement } from "react";

import { COCKPIT_OKLCH_TOKENS } from "./cockpit-default-workspace";
import type { MultiTitlePdDashboardResult } from "./pd-review-watermark-and-credits";
import type { LocalizationTargetLocale } from "./role-cockpit-types";
import type {
  AssistantStyleAssistResult,
  ForeshadowCausalityResult,
  LetteringAndBg3dHandoffResult,
} from "./writer-and-assistant-workflows";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const ACTION_TRANSITION =
  "transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none enabled:active:scale-[0.98]";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold [word-break:keep-all] ${ACTION_TRANSITION} ${FOCUS_RING}`;

/** 회차 간 복선(plant) → 단서(clue) → 회수(payoff) 인과 그래프 순수 OKLCH SVG. */
export function ForeshadowCausalitySvg(props: {
  readonly result: ForeshadowCausalityResult;
}): ReactElement {
  const { result } = props;
  const maxEp = Math.max(result.currentEpisodeNumber, 14);
  const width = 420;
  const height = 166;
  const xForEp = (ep: number): number => 36 + ((ep - 1) / Math.max(1, maxEp - 1)) * (width - 72);
  const yForKind = (kind: "plant" | "clue" | "payoff"): number =>
    kind === "plant" ? 44 : kind === "clue" ? 90 : 128;

  const coordMap = new Map(
    result.nodes.map((node) => [node.id, { x: xForEp(node.episodeNumber), y: yForKind(node.kind) }]),
  );

  return (
    <svg
      data-testid="foreshadow-causality-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="에피소드 간 복선 회수 인과 그래프"
      className="h-44 w-full rounded-xl border border-line"
      style={{ backgroundColor: COCKPIT_OKLCH_TOKENS.canvasBg }}
    >
      <line x1="28" y1="44" x2={width - 28} y2="44" stroke={COCKPIT_OKLCH_TOKENS.gridLine} strokeWidth="1" />
      <line x1="28" y1="90" x2={width - 28} y2="90" stroke={COCKPIT_OKLCH_TOKENS.gridLine} strokeWidth="1" />
      <line x1="28" y1="128" x2={width - 28} y2="128" stroke={COCKPIT_OKLCH_TOKENS.gridLine} strokeWidth="1" />
      <text x="10" y="48" fontSize="9" fill={COCKPIT_OKLCH_TOKENS.inkMuted}>복선</text>
      <text x="10" y="94" fontSize="9" fill={COCKPIT_OKLCH_TOKENS.inkMuted}>단서</text>
      <text x="10" y="132" fontSize="9" fill={COCKPIT_OKLCH_TOKENS.inkMuted}>회수</text>

      {result.edges.map((edge) => {
        const from = coordMap.get(edge.fromNodeId);
        const to = coordMap.get(edge.toNodeId);
        if (!from || !to) return null;
        const midX = (from.x + to.x) / 2;
        const midY = Math.min(from.y, to.y) - 18;
        const strokeColor =
          edge.status === "paradox" || edge.status === "broken"
            ? COCKPIT_OKLCH_TOKENS.dangerInk
            : COCKPIT_OKLCH_TOKENS.forestPrimary;
        return (
          <path
            key={`${edge.fromNodeId}-${edge.toNodeId}`}
            d={`M ${from.x.toFixed(1)} ${from.y.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${to.x.toFixed(1)} ${to.y.toFixed(1)}`}
            fill="none"
            stroke={strokeColor}
            strokeWidth={edge.status === "valid" ? "2" : "2.4"}
            strokeDasharray={edge.status === "valid" ? undefined : "5 3"}
          />
        );
      })}

      {result.nodes.map((node) => {
        const pos = coordMap.get(node.id);
        if (!pos) return null;
        const isDangling = result.danglingPlantIds.includes(node.id);
        const isParadox = result.paradoxNodeIds.includes(node.id);
        const fill = isParadox
          ? COCKPIT_OKLCH_TOKENS.dangerInk
          : isDangling
            ? COCKPIT_OKLCH_TOKENS.warnInk
            : COCKPIT_OKLCH_TOKENS.forestPrimary;
        return (
          <g key={node.id}>
            <circle cx={pos.x} cy={pos.y} r="7" fill={fill} />
            <text x={pos.x} y={pos.y + 18} textAnchor="middle" fontSize="9" fill={COCKPIT_OKLCH_TOKENS.inkPrimary}>
              {`${node.episodeNumber}화`}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** PD 멀티-타이틀 통합 마감 번다운 차트 순수 OKLCH SVG. */
export function PdBurndownChartSvg(props: {
  readonly dashboard: MultiTitlePdDashboardResult;
}): ReactElement {
  const { dashboard } = props;
  const ideal = dashboard.aggregateIdealRemainingByDay;
  const actual = dashboard.aggregateActualRemainingByDay;
  const width = 420;
  const height = 166;
  const maxPanels = Math.max(10, ...ideal, ...actual);
  const count = Math.max(2, ideal.length);

  const toX = (idx: number): number => 42 + (idx / (count - 1)) * (width - 66);
  const toY = (val: number): number => 136 - (val / maxPanels) * 104;
  const idealPath = ideal.map((val, idx) => `${idx === 0 ? "M" : "L"} ${toX(idx).toFixed(1)} ${toY(val).toFixed(1)}`).join(" ");
  const actualPath = actual.map((val, idx) => `${idx === 0 ? "M" : "L"} ${toX(idx).toFixed(1)} ${toY(val).toFixed(1)}`).join(" ");

  return (
    <svg
      data-testid="pd-burndown-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="멀티-타이틀 통합 마감 번다운 차트"
      className="h-44 w-full rounded-xl border border-line"
      style={{ backgroundColor: COCKPIT_OKLCH_TOKENS.canvasBg }}
    >
      {[0, 0.5, 1].map((ratio) => {
        const y = 136 - ratio * 104;
        return (
          <g key={ratio}>
            <line x1="42" y1={y} x2={width - 24} y2={y} stroke={COCKPIT_OKLCH_TOKENS.gridLine} strokeWidth="1" />
            <text x="36" y={y + 3} textAnchor="end" fontSize="9" fill={COCKPIT_OKLCH_TOKENS.inkMuted}>
              {`${Math.round(maxPanels * ratio)}컷`}
            </text>
          </g>
        );
      })}
      <path d={idealPath} fill="none" stroke={COCKPIT_OKLCH_TOKENS.tealLine} strokeWidth="2" strokeDasharray="5 4" />
      <path d={actualPath} fill="none" stroke={COCKPIT_OKLCH_TOKENS.amberLine} strokeWidth="2.6" />
      {actual.map((val, idx) => (
        <g key={`day-${idx}`}>
          <circle cx={toX(idx)} cy={toY(val)} r="3.8" fill={COCKPIT_OKLCH_TOKENS.amberLine} />
          <text x={toX(idx)} y="154" textAnchor="middle" fontSize="9" fill={COCKPIT_OKLCH_TOKENS.inkMuted}>
            {`D-${count - 1 - idx}`}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** 보조 작가 전용 탭 패널(5개 핵심 액션). */
export function AssistantColoristTabView(props: {
  readonly panelId: string;
  readonly tabId: string;
  readonly result: AssistantStyleAssistResult;
  readonly applyBaseColorFix: boolean;
  readonly applyCelStopFix: boolean;
  readonly applyLineWeightFix: boolean;
  readonly simulateOutOfScopeEdit: boolean;
  readonly onToggleBaseColorFix: () => void;
  readonly onToggleCelStopFix: () => void;
  readonly onToggleLineWeightFix: () => void;
  readonly onToggleOutOfScopeEdit: () => void;
  readonly onReset: () => void;
}): ReactElement {
  return (
    <div
      role="tabpanel"
      id={props.panelId}
      aria-labelledby={props.tabId}
      data-testid="role-panel-assistant-colorist"
      className="mt-4 space-y-3"
    >
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-role-action="true"
          onClick={props.onToggleBaseColorFix}
          className={BTN_BASE}
          style={{
            backgroundColor: props.applyBaseColorFix ? COCKPIT_OKLCH_TOKENS.goodSoft : COCKPIT_OKLCH_TOKENS.cardBg,
            border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
          }}
        >
          {props.applyBaseColorFix ? "밑색 ΔE 보정 적용됨" : "밑색 OKLCH 즉시 보정"}
        </button>
        <button
          type="button"
          data-role-action="true"
          onClick={props.onToggleCelStopFix}
          className={BTN_BASE}
          style={{
            backgroundColor: props.applyCelStopFix ? COCKPIT_OKLCH_TOKENS.goodSoft : COCKPIT_OKLCH_TOKENS.cardBg,
            border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
          }}
        >
          {props.applyCelStopFix ? "2단 셀 명암 통일됨" : "셀 명암 2단 보정"}
        </button>
        <button
          type="button"
          data-role-action="true"
          onClick={props.onToggleLineWeightFix}
          className={BTN_BASE}
          style={{
            backgroundColor: props.applyLineWeightFix ? COCKPIT_OKLCH_TOKENS.goodSoft : COCKPIT_OKLCH_TOKENS.cardBg,
            border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
          }}
        >
          {props.applyLineWeightFix ? "선화 2.4px 스냅됨" : "선화 굵기 기준 스냅"}
        </button>
        <button
          type="button"
          data-role-action="true"
          onClick={props.onToggleOutOfScopeEdit}
          className={BTN_BASE}
          style={{
            backgroundColor: props.simulateOutOfScopeEdit ? COCKPIT_OKLCH_TOKENS.dangerSoft : COCKPIT_OKLCH_TOKENS.cardBg,
            border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
          }}
        >
          {props.simulateOutOfScopeEdit ? "미배정 컷 차단 확인 중" : "미배정 컷 편집 차단 테스트"}
        </button>
        <button
          type="button"
          data-role-action="true"
          onClick={props.onReset}
          className={BTN_BASE}
          style={{
            backgroundColor: COCKPIT_OKLCH_TOKENS.panelBg,
            border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderSoft}`,
          }}
        >
          채색 검수 초기화
        </button>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        {props.result.panelAudits.map((audit) => (
          <div
            key={audit.panelId}
            className="rounded-xl border p-3 text-xs"
            style={{
              backgroundColor:
                audit.status === "blocked"
                  ? COCKPIT_OKLCH_TOKENS.dangerSoft
                  : audit.status === "matched"
                    ? COCKPIT_OKLCH_TOKENS.goodSoft
                    : COCKPIT_OKLCH_TOKENS.warnSoft,
              borderColor: COCKPIT_OKLCH_TOKENS.borderSoft,
            }}
          >
            <div className="flex items-center justify-between font-semibold">
              <span>{audit.panelId}</span>
              <span className="tabular-nums">
                {audit.status === "blocked" ? "권한 차단" : `ΔE ${audit.deltaE100}`}
              </span>
            </div>
            <p className="mt-1 [word-break:keep-all]" style={{ color: COCKPIT_OKLCH_TOKENS.inkMuted }}>
              {audit.status === "blocked"
                ? audit.accessReasonKo
                : audit.correctionCommands.length === 0
                  ? "메인 작가 화풍 기준과 일치합니다."
                  : audit.correctionCommands[0].summaryKo}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 식자·현지화 전용 탭 패널(5개 핵심 액션). */
export function LettererLocalizerTabView(props: {
  readonly panelId: string;
  readonly tabId: string;
  readonly result: LetteringAndBg3dHandoffResult;
  readonly enabledLocales: readonly LocalizationTargetLocale[];
  readonly expandedSafeBox: boolean;
  readonly onToggleLocale: (locale: LocalizationTargetLocale) => void;
  readonly onToggleExpandedSafeBox: () => void;
  readonly onReset: () => void;
}): ReactElement {
  return (
    <div
      role="tabpanel"
      id={props.panelId}
      aria-labelledby={props.tabId}
      data-testid="role-panel-letterer-localizer"
      className="mt-4 space-y-3"
    >
      <div className="flex flex-wrap gap-2">
        {(["en", "de", "th"] as const).map((locale) => {
          const active = props.enabledLocales.includes(locale);
          const label =
            locale === "en" ? "영어(1.28x)" : locale === "de" ? "독일어(1.44x)" : "태국어(성조+1.34x)";
          return (
            <button
              key={locale}
              type="button"
              data-role-action="true"
              onClick={() => props.onToggleLocale(locale)}
              className={BTN_BASE}
              style={{
                backgroundColor: active ? COCKPIT_OKLCH_TOKENS.forestSoft : COCKPIT_OKLCH_TOKENS.cardBg,
                border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
              }}
            >
              {label}
            </button>
          );
        })}
        <button
          type="button"
          data-role-action="true"
          onClick={props.onToggleExpandedSafeBox}
          className={BTN_BASE}
          style={{
            backgroundColor: props.expandedSafeBox ? COCKPIT_OKLCH_TOKENS.goodSoft : COCKPIT_OKLCH_TOKENS.cardBg,
            border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
          }}
        >
          {props.expandedSafeBox ? "안전 박스 확장 적용됨" : "안전 박스 여백 자동 확장"}
        </button>
        <button
          type="button"
          data-role-action="true"
          onClick={props.onReset}
          className={BTN_BASE}
          style={{
            backgroundColor: COCKPIT_OKLCH_TOKENS.panelBg,
            border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderSoft}`,
          }}
        >
          현지화 설정 초기화
        </button>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {props.result.letteringAudits.map((audit) => (
          <div
            key={audit.balloonId}
            className="rounded-xl border p-3 text-xs"
            style={{
              backgroundColor: audit.hasLocaleOverflow
                ? COCKPIT_OKLCH_TOKENS.warnSoft
                : COCKPIT_OKLCH_TOKENS.goodSoft,
              borderColor: COCKPIT_OKLCH_TOKENS.borderSoft,
            }}
          >
            <div className="flex items-center justify-between font-semibold">
              <span>{`${audit.cutId} · ${audit.balloonId}`}</span>
              <span className="tabular-nums">{audit.hasLocaleOverflow ? "팽창 넘침 주의" : "전 언어 안전"}</span>
            </div>
            <ul className="mt-1.5 space-y-1 tabular-nums">
              {audit.projections.map((proj) => (
                <li key={proj.locale} className="flex justify-between">
                  <span>{proj.locale.toUpperCase()}</span>
                  <span>
                    {proj.overflowPx > 0
                      ? `넘침 +${proj.overflowPx}px (권장 폰트 ${proj.recommendedFontSizePx}px)`
                      : `안전 (${proj.projectedLines}줄)`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 배경·3D 아티스트 전용 탭 패널(5개 핵심 액션). */
export function Bg3dArtistTabView(props: {
  readonly panelId: string;
  readonly tabId: string;
  readonly result: LetteringAndBg3dHandoffResult;
  readonly snapFov: boolean;
  readonly snapHorizon: boolean;
  readonly snapLightAzimuth: boolean;
  readonly wrapBoundaryTest: boolean;
  readonly onToggleSnapFov: () => void;
  readonly onToggleSnapHorizon: () => void;
  readonly onToggleSnapLightAzimuth: () => void;
  readonly onToggleWrapBoundary: () => void;
  readonly onReset: () => void;
}): ReactElement {
  return (
    <div
      role="tabpanel"
      id={props.panelId}
      aria-labelledby={props.tabId}
      data-testid="role-panel-bg3d-artist"
      className="mt-4 space-y-3"
    >
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-role-action="true"
          onClick={props.onToggleSnapFov}
          className={BTN_BASE}
          style={{
            backgroundColor: props.snapFov ? COCKPIT_OKLCH_TOKENS.goodSoft : COCKPIT_OKLCH_TOKENS.cardBg,
            border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
          }}
        >
          {props.snapFov ? "화각 38° 스냅 완료" : "기준 화각(FOV) 스냅"}
        </button>
        <button
          type="button"
          data-role-action="true"
          onClick={props.onToggleSnapHorizon}
          className={BTN_BASE}
          style={{
            backgroundColor: props.snapHorizon ? COCKPIT_OKLCH_TOKENS.goodSoft : COCKPIT_OKLCH_TOKENS.cardBg,
            border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
          }}
        >
          {props.snapHorizon ? "지평선 46% 정렬 완료" : "지평선 높이 정렬"}
        </button>
        <button
          type="button"
          data-role-action="true"
          onClick={props.onToggleSnapLightAzimuth}
          className={BTN_BASE}
          style={{
            backgroundColor: props.snapLightAzimuth ? COCKPIT_OKLCH_TOKENS.goodSoft : COCKPIT_OKLCH_TOKENS.cardBg,
            border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
          }}
        >
          {props.snapLightAzimuth ? "광원 355° 정렬 완료" : "광원 방위각 정렬"}
        </button>
        <button
          type="button"
          data-role-action="true"
          onClick={props.onToggleWrapBoundary}
          className={BTN_BASE}
          style={{
            backgroundColor: props.wrapBoundaryTest ? COCKPIT_OKLCH_TOKENS.forestSoft : COCKPIT_OKLCH_TOKENS.cardBg,
            border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderStrong}`,
          }}
        >
          {props.wrapBoundaryTest ? "355°↔5° 원형각 검증 중" : "광원 355°↔5° 경계각 검증"}
        </button>
        <button
          type="button"
          data-role-action="true"
          onClick={props.onReset}
          className={BTN_BASE}
          style={{
            backgroundColor: COCKPIT_OKLCH_TOKENS.panelBg,
            border: `1px solid ${COCKPIT_OKLCH_TOKENS.borderSoft}`,
          }}
        >
          3D 컷 카메라 초기화
        </button>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {props.result.bg3dAudits.map((shot) => (
          <div
            key={shot.cutId}
            className="rounded-xl border p-3 text-xs tabular-nums"
            style={{
              backgroundColor:
                shot.status === "aligned" ? COCKPIT_OKLCH_TOKENS.goodSoft : COCKPIT_OKLCH_TOKENS.warnSoft,
              borderColor: COCKPIT_OKLCH_TOKENS.borderSoft,
            }}
          >
            <div className="flex items-center justify-between font-semibold">
              <span>{`${shot.cutId} · ${shot.shotLabel}`}</span>
              <span>{shot.status === "aligned" ? "일관성 통과" : "보정 필요"}</span>
            </div>
            <p className="mt-1" style={{ color: COCKPIT_OKLCH_TOKENS.inkMuted }}>
              {`화각 오차 ${shot.fovDriftDeg}° · 지평선 오차 ${Math.round(shot.horizonDriftRatio * 100)}% · 광원 오차 ${shot.lightAzimuthDriftDeg}°`}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
