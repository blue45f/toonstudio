/**
 * Top Chrome, Multi-Source Ingestion, Structural Anchors, Challenge Spark Preset, Cold-Start Chooser & Pre-Lens Deconstruction.
 */

import { useRef, useState, type KeyboardEvent } from "react";
import {
  BookOpen, Database, Dices, ExternalLink, FileText, GitMerge,
  Layers, RotateCcw, Shield, ShieldCheck, SlidersHorizontal, Wand2, X,
} from "lucide-react";

import { buildChallengeSparkPlan, buildFreshIdeasSourceFromChallengeSpark, SPARK_CAMERAS, SPARK_MOODS } from "./challenge-spark-remix";
import {
  buildColdStartChooser, classifyFreshIdeasTriggerIntent, FRESH_IDEAS_100_CAPABILITIES,
  SOURCE_KIND_OPTIONS, type FreshIdeasSourceKind,
} from "./fresh-ideas-contracts";
import type { extractEpisodeTelemetryForFreshIdeas } from "./fresh-ideas-episode-telemetry-adapter";
import type { MultiSourceIngestionBundle, ThesisDeconstructionResult } from "./fresh-ideas-ingest-deconstruct";
import type { BlindSpotAxisFinding, BlindSpotAxisId, FreshIdeaLensCardV2 } from "./fresh-ideas-lenses-engine";
import type { auditFreshIdeasQualityAndSafety } from "./fresh-ideas-quality-ecosystem";
import { MULTIMODAL_QUICK_PRESETS } from "./fresh-ideas-structural-anchors";
import { resolveRovingKeyIndex } from "./fresh-ideas-workspace-export-bridge";
import { StudioFreshIdeasTelemetryBar } from "./StudioFreshIdeasTelemetryBar";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const ROUTE_LABELS_KO: Record<ReturnType<typeof classifyFreshIdeasTriggerIntent>, string> = {
  "generate-fresh-ideas": "generate-fresh-ideas · 5각도 에디토리얼 리믹스",
  "plain-summary": "일반 요약 라우팅 (리믹스 제외 · 핵심 요약 권장)",
  "match-my-writing-style": "match-my-writing-style 라우팅 (문체 변환 전용)",
  "get-more-perspectives": "get-more-perspectives 라우팅 (5인 자문단 투표)",
  "prep-for-meetings": "prep-for-meetings 라우팅 (30초 회의 브리프)",
  "focus-my-energy": "focus-my-energy 라우팅 (에너지 기반 할 일 정렬)",
};

export interface CustomSourceDraftState {
  readonly enabled: boolean;
  readonly promptOrGoalKo: string;
  readonly kind: FreshIdeasSourceKind;
  readonly titleKo: string;
  readonly contentKo: string;
  readonly url: string;
  readonly secondDocTitleKo: string;
  readonly secondDocContentKo: string;
}

export function FreshIdeasWorkbenchTopChrome({
  disabled = false,
  promotedHybridLens,
  privacyMaskEnabled,
  audit,
  savedBankCount,
  canAutoUnslop,
  episodeTelemetry,
  onClearHybridLens,
  onTogglePrivacyMask,
  onAutoUnslopDraft,
}: {
  readonly disabled?: boolean;
  readonly promotedHybridLens: FreshIdeaLensCardV2 | null;
  readonly privacyMaskEnabled: boolean;
  readonly audit: ReturnType<typeof auditFreshIdeasQualityAndSafety>;
  readonly savedBankCount: number;
  readonly canAutoUnslop: boolean;
  readonly episodeTelemetry: ReturnType<typeof extractEpisodeTelemetryForFreshIdeas>;
  readonly onClearHybridLens: () => void;
  readonly onTogglePrivacyMask: () => void;
  readonly onAutoUnslopDraft: () => void;
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpen size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
          <span className="text-sm font-medium text-fg">Fresh Ideas v3 에디토리얼 리믹스 워크벤치</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {promotedHybridLens && (
            <button
              type="button" disabled={disabled} data-testid="fresh-ideas-active-hybrid-badge"
              onClick={onClearHybridLens}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-raised px-2.5 py-1 font-mono text-xs text-fg ${MOTION_BTN}`}
            >
              <GitMerge size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
              <span>결합 활성: {promotedHybridLens.indexTag}</span>
              <X size={12} strokeWidth={1.5} aria-hidden />
            </button>
          )}
          <button
            type="button" disabled={disabled} aria-pressed={privacyMaskEnabled}
            data-testid="fresh-ideas-global-privacy-mask-toggle" onClick={onTogglePrivacyMask}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs ${
              privacyMaskEnabled ? "border-accent bg-raised font-medium text-fg" : "border-line bg-panel text-fg-3 hover:bg-raised"
            } ${MOTION_BTN}`}
          >
            <Shield size={13} strokeWidth={1.5} className={privacyMaskEnabled ? "shrink-0 text-accent" : "shrink-0"} aria-hidden />
            <span>{privacyMaskEnabled ? "전역 비식별 ON" : "비식별 OFF"}</span>
          </button>
          <span data-testid="fresh-ideas-v2-capability-badge" className="inline-flex items-center gap-1.5 rounded border border-line bg-raised px-2 py-1 font-mono text-xs tabular-nums text-fg-2">
            <ShieldCheck size={14} strokeWidth={1.5} className={audit.passed ? "shrink-0 text-good" : "shrink-0 text-warn"} aria-hidden />
            {FRESH_IDEAS_100_CAPABILITIES.length}/100 규격 · Unslop {audit.score100}점
          </span>
          <span data-testid="fresh-ideas-bank-count" className="inline-flex items-center gap-1 rounded border border-line bg-panel px-2 py-1 font-mono text-xs tabular-nums text-fg-3">
            <Database size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
            뱅크 {savedBankCount}건
          </span>
        </div>
      </div>

      {audit.violations.length > 0 && (
        <div
          role="status"
          data-testid="fresh-ideas-audit-violations"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-fg-2"
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            {audit.violations.map((v, idx) => (
              <p key={`${v.code}-${idx}`} className="font-mono">[{v.code}] {v.detailKo}</p>
            ))}
          </div>
          {canAutoUnslop && (
            <button
              type="button" disabled={disabled} data-testid="fresh-ideas-auto-unslop-btn"
              onClick={onAutoUnslopDraft}
              className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-accent bg-card px-3 py-1.5 text-xs font-medium text-fg hover:bg-raised ${MOTION_BTN}`}
            >
              <Wand2 size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
              <span>금칙 부호·상투어 자동 정제</span>
            </button>
          )}
        </div>
      )}

      <StudioFreshIdeasTelemetryBar telemetry={episodeTelemetry} />
    </>
  );
}

export function FreshIdeasSourceAndDeconstructDrawer({
  disabled = false, draft, bundle, deconstruction, blindSpotAxes,
  selectedBlindSpotAxis, onChangeDraft, onResetToLiveSource, onSelectBlindSpotAxis,
}: {
  readonly disabled?: boolean;
  readonly draft: CustomSourceDraftState;
  readonly bundle: MultiSourceIngestionBundle;
  readonly deconstruction: ThesisDeconstructionResult;
  readonly blindSpotAxes: readonly BlindSpotAxisFinding[];
  readonly selectedBlindSpotAxis?: BlindSpotAxisId;
  readonly onChangeDraft: (next: CustomSourceDraftState) => void;
  readonly onResetToLiveSource?: () => void;
  readonly onSelectBlindSpotAxis: (axis: BlindSpotAxisId) => void;
}) {
  const [open, setOpen] = useState(false);
  const [sparkSeed, setSparkSeed] = useState(0);
  const blindSpotRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const coldStartOptions = buildColdStartChooser();
  const routeDecision = classifyFreshIdeasTriggerIntent(draft.promptOrGoalKo || "이 원문을 새 각도로 리믹스해줘");
  const anchorBadges = bundle.structuralAnchors.summaryBadgesKo;

  const handleLoadChallengeSpark = () => {
    const mood = SPARK_MOODS[sparkSeed % SPARK_MOODS.length]!;
    const camera = SPARK_CAMERAS[sparkSeed % SPARK_CAMERAS.length]!;
    const plan = buildChallengeSparkPlan({
      challenge: {
        id: `wb-spark-${sparkSeed + 1}`,
        title: draft.titleKo.trim() || "주간 3컷 스파크 챌린지",
        theme: "첫 3컷 안 시선 정지와 반전 연출 설계",
      },
      moodId: mood.id,
      cameraId: camera.id,
      seed: sparkSeed,
    });
    const sparkSource = buildFreshIdeasSourceFromChallengeSpark(plan);
    setSparkSeed((prev) => prev + 1);
    onChangeDraft({
      ...draft,
      enabled: true,
      kind: sparkSource.kind,
      titleKo: sparkSource.title,
      contentKo: sparkSource.content,
    });
  };

  const handleBlindSpotKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const nextIdx = resolveRovingKeyIndex(event.key, index, blindSpotAxes.length);
    if (nextIdx === null) return;
    event.preventDefault();
    const target = blindSpotAxes[nextIdx];
    if (!target) return;
    onSelectBlindSpotAxis(target.axis);
    blindSpotRefs.current[nextIdx]?.focus();
  };

  return (
    <div className="rounded-lg border border-line bg-panel p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button" disabled={disabled} aria-expanded={open}
          data-testid="fresh-ideas-source-drawer-toggle"
          onClick={() => setOpen((prev) => !prev)}
          className={`inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-fg hover:bg-raised ${MOTION_BTN}`}
        >
          <FileText size={15} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
          <span>원문 멀티소스 입력 · 사전 해체 · 5축 사각지대 점검</span>
        </button>
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-fg-3">
          <span data-testid="fresh-ideas-density-badge">
            밀도: {bundle.densityTier} · 소스 {bundle.sourceCount}건
          </span>
          {bundle.regulatedDomain !== "none" && (
            <span className="rounded border border-warn/40 bg-warn/10 px-2 py-0.5 text-warn">
              안전선: {bundle.regulatedDomain}
            </span>
          )}
        </div>
      </div>

      {anchorBadges.length > 0 && (
        <div
          data-testid="fresh-ideas-structural-anchors-bar"
          className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-xs tabular-nums text-fg-2"
        >
          <span className="text-fg-3">구조 앵커:</span>
          {anchorBadges.map((badge) => (
            <span key={badge} className="rounded border border-line bg-card px-2 py-0.5">
              {badge}
            </span>
          ))}
        </div>
      )}

      {open && (
        <div data-testid="fresh-ideas-source-drawer-body" className="mt-3 flex flex-col gap-3 border-t border-line pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button" disabled={disabled}
                data-testid="fresh-ideas-preset-review-feedback"
                onClick={() =>
                  onChangeDraft({
                    ...draft,
                    enabled: true,
                    kind: "meeting-transcript",
                    titleKo: "PD 검수 반려 피드백 · 1화 클라이맥스 선굵기 지적",
                    contentKo:
                      "김PD: 3D 배경 투시는 안정적이지만 주인공 클로즈업 외곽선이 얇아 시선이 분산되고 감정선 전달이 지연된다.\n박작가: 하지만 일정상 전면 재작화는 불가하므로 외곽선 기준선만 잠그자.",
                    secondDocTitleKo: "독자 베스트 댓글 이탈 반응",
                    secondDocContentKo:
                      "베스트 댓글 요약: 세계관 설명 말풍선이 한 컷에 몰려 스크롤이 멈추고 하이라이트 대사가 눈에 안 들어온다?",
                  })
                }
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg ${MOTION_BTN}`}
              >
                <Layers size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                <span>검수 반려 + 독자 댓글 교차 리믹스 프리셋</span>
              </button>
              <button
                type="button" disabled={disabled}
                data-testid="fresh-ideas-preset-challenge-spark"
                onClick={handleLoadChallengeSpark}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                <Dices size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                <span>챌린지 3컷 스파크 인입</span>
              </button>
              {MULTIMODAL_QUICK_PRESETS.map((preset) => (
                <button
                  key={preset.id} type="button" disabled={disabled}
                  data-testid={`fresh-ideas-preset-${preset.id}`}
                  onClick={() =>
                    onChangeDraft({
                      ...draft, enabled: true, kind: preset.kind,
                      titleKo: preset.titleKo, contentKo: preset.contentKo,
                    })
                  }
                  className={`inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
                >
                  {preset.badgeKo}
                </button>
              ))}
            </div>
            {draft.enabled && onResetToLiveSource && (
              <button
                type="button" disabled={disabled}
                data-testid="fresh-ideas-source-reset-btn"
                onClick={onResetToLiveSource}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                <RotateCcw size={13} strokeWidth={1.5} className="shrink-0" aria-hidden />
                <span>원본 라이브 원고 복원</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {coldStartOptions.map((opt) => (
              <button
                key={opt.id} type="button" disabled={disabled}
                data-testid={`fresh-ideas-cold-start-${opt.id}`}
                onClick={() =>
                  onChangeDraft({
                    ...draft, enabled: true, kind: opt.sampleKind,
                    titleKo: opt.sampleTitleKo, contentKo: opt.sampleContentKo,
                  })
                }
                className={`flex min-h-11 flex-col items-start justify-between gap-1 rounded-lg border border-line bg-card p-2.5 text-left hover:border-accent ${MOTION_BTN}`}
              >
                <span className="text-xs font-medium text-fg">{opt.labelKo}</span>
                <span className="line-clamp-2 text-xs leading-4 text-fg-3">{opt.promptHintKo}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <label className="flex flex-col gap-1 sm:col-span-5">
              <span className="text-xs font-medium text-fg-2">요청 의도 · 트리거 라우터 점검</span>
              <input
                type="text" disabled={disabled} data-testid="fresh-ideas-trigger-input"
                value={draft.promptOrGoalKo} placeholder="예: 이 아티클 새 각도로 리믹스해줘 / 요약만 해줘"
                onChange={(e) => onChangeDraft({ ...draft, promptOrGoalKo: e.target.value })}
                className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg"
              />
              <span data-testid="fresh-ideas-trigger-route-readout" className="font-mono text-xs text-fg-3">
                라우팅 판정: {ROUTE_LABELS_KO[routeDecision]}
              </span>
            </label>

            <label className="flex flex-col gap-1 sm:col-span-3">
              <span className="text-xs font-medium text-fg-2">원문 소스 유형 (11종)</span>
              <select
                disabled={disabled} data-testid="fresh-ideas-source-kind-select" value={draft.kind}
                onChange={(e) => onChangeDraft({ ...draft, enabled: true, kind: e.target.value as FreshIdeasSourceKind })}
                className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
              >
                {SOURCE_KIND_OPTIONS.map((opt) => (<option key={opt.id} value={opt.id}>{opt.labelKo}</option>))}
              </select>
            </label>

            <label className="flex flex-col gap-1 sm:col-span-4">
              <span className="text-xs font-medium text-fg-2">출처 URL (전 구간 보존)</span>
              <input
                type="url" disabled={disabled} data-testid="fresh-ideas-source-url-input"
                value={draft.url} placeholder="https://example.com/report"
                onChange={(e) => onChangeDraft({ ...draft, enabled: true, url: e.target.value })}
                className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-fg-2">주 원문 제목 · 본문</span>
              <input
                type="text" disabled={disabled} data-testid="fresh-ideas-source-title-input"
                value={draft.titleKo} placeholder="리믹스할 문서·회차·릴리즈 제목"
                onChange={(e) => onChangeDraft({ ...draft, enabled: true, titleKo: e.target.value })}
                className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg"
              />
              <textarea
                rows={2} disabled={disabled} data-testid="fresh-ideas-source-content-input"
                value={draft.contentKo} placeholder="기사 문단, [00:00] 유튜브 자막, 회의록(발화자:), CSV 표를 붙여 넣으세요."
                onChange={(e) => onChangeDraft({ ...draft, enabled: true, contentKo: e.target.value })}
                className="rounded-lg border border-line bg-card p-2.5 text-xs leading-5 text-fg"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-fg-2">교차 비교용 보조 원문 (선택 · 다중 문서 충돌 추출)</span>
              <input
                type="text" disabled={disabled} data-testid="fresh-ideas-second-title-input"
                value={draft.secondDocTitleKo} placeholder="두 번째 문서·댓글·인터뷰 제목 (선택)"
                onChange={(e) => onChangeDraft({ ...draft, enabled: true, secondDocTitleKo: e.target.value })}
                className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg"
              />
              <textarea
                rows={2} disabled={disabled} data-testid="fresh-ideas-second-content-input"
                value={draft.secondDocContentKo} placeholder="두 번째 관점이나 현장 반론을 입력하면 합의·충돌·공통 사각지대를 합성해요."
                onChange={(e) => onChangeDraft({ ...draft, enabled: true, secondDocContentKo: e.target.value })}
                className="rounded-lg border border-line bg-card p-2.5 text-xs leading-5 text-fg"
              />
            </label>
          </div>

          <div data-testid="fresh-ideas-deconstruction-summary" className="grid grid-cols-1 gap-2 rounded-lg border border-line bg-card p-3 sm:grid-cols-2">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 font-medium text-fg">
                <SlidersHorizontal size={14} strokeWidth={1.5} className="text-fg-2" aria-hidden />
                <span>사전 논지 해체 (숨은 전제 · 논리 도약 · 2차 파급)</span>
              </span>
              <p className="text-fg-2">전제 1: {deconstruction.unspokenAssumptionsKo[0]}</p>
              <p className="text-fg-2">논리 도약: {deconstruction.logicalLeapKo}</p>
              <p className="text-fg-3">2차 파급: {deconstruction.secondOrderChainKo}</p>
              <p className="text-fg-3">합의/충돌: {bundle.directClashKo}</p>
            </div>
            <div className="space-y-1.5">
              <span className="block font-medium text-fg">5축 사각지대 스캐너 (05번 렌즈 축 전환)</span>
              <div role="group" aria-label="5축 사각지대 스캐너" className="flex flex-wrap gap-1.5">
                {blindSpotAxes.map((item, idx) => {
                  const active = (selectedBlindSpotAxis ?? "maintenance-debt") === item.axis;
                  return (
                    <button
                      key={item.axis} ref={(el) => { blindSpotRefs.current[idx] = el; }}
                      type="button" disabled={disabled} aria-pressed={active}
                      data-testid={`fresh-ideas-blindspot-${item.axis}`}
                      onClick={() => onSelectBlindSpotAxis(item.axis)}
                      onKeyDown={(event) => handleBlindSpotKeyDown(event, idx)}
                      className={`min-h-11 rounded-lg border px-2.5 py-1.5 font-mono text-xs tabular-nums ${
                        active ? "border-accent bg-raised font-medium text-fg" : "border-line bg-panel text-fg-3 hover:bg-raised"
                      } ${MOTION_BTN}`}
                    >
                      {item.labelKo} {item.score100}
                    </button>
                  );
                })}
              </div>
              {bundle.preservedUrls.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {bundle.preservedUrls.map((url) => (
                    <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-mono text-xs text-accent underline">
                      <span>원문 링크 확인</span>
                      <ExternalLink size={11} strokeWidth={1.5} aria-hidden />
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
