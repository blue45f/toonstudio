/**
 * 제작·연출 통합 스튜디오 패널:
 * ① 해시 DAG·OTIO 타임라인 ② 3D 멀티컷 부분 패치 ③ 무설치 핀 리뷰·감독 게이트 ④ 2D 파츠 리깅·팔레트 잠금.
 *
 * - P0-1: 브라우저 번들에 HMAC 서명 비밀키를 절대 내장하지 않으며, signingSecret 미주입 시
 *   토큰 발급·핀 변경·총감독 승인을 모두 Fail-Closed 차단한다(실시계 + revokedLinkIds 필수 전달).
 * - forced-colors 포커스 링·선택 탭 시스템 색·role="alert" 보안 알림·모션 축소 대응.
 */

import {
  Box, CheckCircle2, Film, GitBranch, Link2, Lock, Palette,
  RotateCcw, ShieldAlert, ShieldCheck, SlidersHorizontal, Sparkles, UserCheck,
} from "lucide-react";
import { useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactElement } from "react";

import { utf8ByteLength } from "./deterministic-crypto";
import {
  addReviewPinThread, countOpenBlockingPins, createSampleReviewWorkspace,
  createUnsignedPreviewReviewWorkspace, evaluateExportEligibility, issueEphemeralReviewLink,
  resolveReviewPinThread, transitionDirectorApprovalGate, updateSplitCompareSlider, verifyEphemeralReviewLink,
  type DirectorApprovalGateState, type EphemeralReviewLink, type ReviewLinkScope,
  type ReviewPinThread, type StageSplitCompareState,
} from "./ephemeral-pin-review-and-split-compare";
import {
  PRODUCTION_STAGES, buildProductionHashDag, createSampleProductionTimeline,
  exportVerticalCutsToOtioJson, planIncrementalDagRebuild, validateOtioTimelineSchema,
  type IncrementalRebuildPlan,
} from "./hash-dag-layer-timeline-and-otio";
import {
  SURGICAL_TARGET_REGIONS, appendSurgicalRegionPatch, createSampleMulticutStageInput,
  createSurgicalPatchStack, planMulticutStagePasses, rollbackSurgicalPatch,
  verifySurgicalPatchStackIntegrity, type SurgicalPatchStack, type SurgicalTargetRegion,
} from "./multicut-depth-normal-surgical-patch";
import {
  applyBatchPaletteCorrection, auditEpisodePaletteConsistency, buildSingleArt2dRigManifest,
  createSampleCharacterRigAndPalette, formatOklchCss,
  type CelShadingMode, type EpisodeCutColorSample, type ExpressionPresetId,
} from "./single-art-2d-rig-and-palette-lock";

export type StudioDagPatchTabId = "dag-otio" | "surgical-patch" | "pin-review" | "rig-palette";

export interface StudioDagTimelineAndCutPatchPanelProps {
  readonly initialTab?: StudioDagPatchTabId;
  readonly className?: string;
  /** 로컬 시뮬레이션·테스트 전용 서명 키(>=32바이트). 운영 환경에서는 서버 KMS 검증만 사용하며 미주입 시 Fail-Closed. */
  readonly signingSecret?: string;
  /** 테스트·시뮬레이션용 시계 주입(기본값: 실시간 `Date.now`). */
  readonly nowProvider?: () => number;
}

const TABS: readonly { readonly id: StudioDagPatchTabId; readonly label: string }[] = [
  { id: "dag-otio", label: "해시 DAG·OTIO 타임라인" },
  { id: "surgical-patch", label: "3D 멀티컷 부분 패치" },
  { id: "pin-review", label: "무설치 핀 리뷰·감독 게이트" },
  { id: "rig-palette", label: "2D 파츠 리깅·팔레트 잠금" },
];

const CALM_ATELIER_VARS = {
  "--atelier-alabaster": "oklch(0.98 0.008 90)",
  "--atelier-linen": "oklch(0.955 0.011 88)",
  "--atelier-forest": "oklch(0.34 0.06 160)",
} as CSSProperties;

const FOCUS_STYLE =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas forced-colors:focus-visible:outline-solid forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-[color:Highlight]";
const TACTILE_MOTION =
  "transition-[background-color,border-color,color,transform] duration-150 motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100";
const BTN_PRIMARY = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-accent bg-accent px-3.5 py-2 text-xs font-semibold text-on-accent hover:bg-accent-2 disabled:cursor-not-allowed disabled:opacity-50 ${TACTILE_MOTION} ${FOCUS_STYLE}`;
const BTN_SECONDARY = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-line bg-canvas px-3 py-2 text-xs font-semibold text-fg hover:border-line-strong hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50 ${TACTILE_MOTION} ${FOCUS_STYLE}`;
const TAB_BTN = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold ${TACTILE_MOTION} ${FOCUS_STYLE}`;
const TAB_SELECTED = "border-accent bg-accent text-on-accent forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-color-adjust-none";
const TAB_IDLE = "border-transparent bg-transparent text-fg-2 hover:bg-raised hover:text-fg";

const PATCH_PRESETS: Readonly<Record<SurgicalTargetRegion, { readonly cutId: string; readonly maskId: number; readonly box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }; readonly instruction: string }>> = {
  hand: { cutId: "cut-02", maskId: 201, box: { x: 0.42, y: 0.46, width: 0.2, height: 0.18 }, instruction: "오른손 검지 관절 각도를 찻잔 손잡이에 자연스럽게 정렬" },
  expression: { cutId: "cut-02", maskId: 203, box: { x: 0.34, y: 0.18, width: 0.24, height: 0.2 }, instruction: "서윤의 눈매를 부드럽게 완화하고 시선을 창가로 유도" },
  prop: { cutId: "cut-02", maskId: 202, box: { x: 0.5, y: 0.58, width: 0.18, height: 0.16 }, instruction: "도자기 찻잔 김 표현 보강 및 손잡이 반사광 정리" },
  lighting: { cutId: "cut-01", maskId: 102, box: { x: 0.08, y: 0.1, width: 0.3, height: 0.45 }, instruction: "창가 빗방울 림라이트 대비를 부드럽게 조정" },
  silhouette: { cutId: "cut-01", maskId: 101, box: { x: 0.36, y: 0.22, width: 0.28, height: 0.58 }, instruction: "어깨 코트 외곽선 실루엣을 또렷하게 정리" },
};

function resolveSafeInitialTab(candidate: StudioDagPatchTabId | undefined): StudioDagPatchTabId {
  return TABS.some((tab) => tab.id === candidate) ? (candidate as StudioDagPatchTabId) : TABS[0].id;
}

const DEFAULT_NOW_PROVIDER = (): number => Date.now();

/** 5단계 해시 DAG·OTIO·3D 멀티컷 패치·무설치 핀 리뷰·2D 리깅·팔레트 잠금 통합 패널. */
export function StudioDagTimelineAndCutPatchPanel({
  initialTab,
  className = "",
  signingSecret,
  nowProvider = DEFAULT_NOW_PROVIDER,
}: StudioDagTimelineAndCutPatchPanelProps = {}): ReactElement {
  const uid = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const noticeSeqRef = useRef<number>(0);
  const [activeTab, setActiveTab] = useState<StudioDagPatchTabId>(() => resolveSafeInitialTab(initialTab));
  const [liveMessage, setLiveMessage] = useState<string>(
    "제작·연출 통합 패널이 준비됐습니다. 모든 작업은 로컬 우선·AI 비학습 정책으로 잠겨 있습니다.",
  );
  const [securityAlert, setSecurityAlert] = useState<string | null>(null);

  const hasValidSigningSecret = typeof signingSecret === "string" && utf8ByteLength(signingSecret) >= 32;

  const announceRoutine = (message: string): void => {
    noticeSeqRef.current += 1;
    setSecurityAlert(null);
    setLiveMessage(`[#${noticeSeqRef.current}] ${message}`);
  };

  const announceSecurityBlock = (message: string): void => {
    noticeSeqRef.current += 1;
    setSecurityAlert(`[#${noticeSeqRef.current}] ${message}`);
  };

  // ① 해시 DAG + OTIO 상태 (누적 activeDag 기준 재빌드로 이전 컷 수정 보존)
  const sampleTimeline = useMemo(() => createSampleProductionTimeline(), []);
  const baseDag = useMemo(() => buildProductionHashDag(sampleTimeline.nodes), [sampleTimeline.nodes]);
  const [selectedCutForEdit, setSelectedCutForEdit] = useState<string>("cut-02");
  const [dagRevision, setDagRevision] = useState<number>(1);
  const [rebuildPlan, setRebuildPlan] = useState<IncrementalRebuildPlan | null>(null);
  const activeDag = rebuildPlan?.rebuiltDag ?? baseDag;

  const otioResult = useMemo(
    () => exportVerticalCutsToOtioJson({ episodeTitle: sampleTimeline.episodeTitle, fps: 24, dagRootHash: activeDag.rootGraphHash, cuts: sampleTimeline.cuts }),
    [activeDag.rootGraphHash, sampleTimeline.cuts, sampleTimeline.episodeTitle],
  );
  const otioValidation = useMemo(() => validateOtioTimelineSchema(otioResult.json), [otioResult.json]);

  // ② 3D 멀티컷 패스 + append-only 해시 이벤트 로그 비파괴 부분 패치 상태
  const stagePlan = useMemo(() => planMulticutStagePasses(createSampleMulticutStageInput()).plan, []);
  const [selectedRegion, setSelectedRegion] = useState<SurgicalTargetRegion>("hand");
  const [patchStack, setPatchStack] = useState<SurgicalPatchStack>(() => {
    const initPlan = planMulticutStagePasses(createSampleMulticutStageInput()).plan;
    if (!initPlan) {
      return { stageId: "", baseBundleHash: "", entries: [], eventLog: [], logHeadHash: "", activeHeadHash: "", headSealHmac: null, activeCount: 0, rolledBackCount: 0 };
    }
    const seed = appendSurgicalRegionPatch(createSurgicalPatchStack(initPlan), initPlan, {
      cutId: "cut-02", regionKind: "hand", targetMaskId: 201, normalizedBox: PATCH_PRESETS.hand.box,
      featherPx: 8, promptInstruction: PATCH_PRESETS.hand.instruction, preserveDepthLock: true, preserveNormalLock: true, noTrainRequired: true,
    });
    return seed.stack;
  });
  const stackIntegrity = useMemo(() => (stagePlan ? verifySurgicalPatchStackIntegrity(patchStack, stagePlan) : null), [patchStack, stagePlan]);

  // ③ 무설치 만료 리뷰 링크 · 핀 피드백 · 스플릿 비교 · 총감독 게이트 (클라이언트 비밀키 미내장 · Fail-Closed)
  const [linkScope, setLinkScope] = useState<ReviewLinkScope>("director-approve");
  const [revokedLinkIds, setRevokedLinkIds] = useState<ReadonlySet<string>>(() => new Set<string>());
  const [reviewStateSeed] = useState(() => {
    const nowMs = nowProvider();
    if (typeof signingSecret === "string" && utf8ByteLength(signingSecret) >= 32) {
      return createSampleReviewWorkspace({ signingSecret, nowMs });
    }
    const unsigned = createUnsignedPreviewReviewWorkspace(nowMs);
    return { baseTimeMs: nowMs, link: null as EphemeralReviewLink | null, revokedLinkIds: new Set<string>(), ...unsigned };
  });
  const [reviewLink, setReviewLink] = useState<EphemeralReviewLink | null>(reviewStateSeed.link);
  const [pinThreads, setPinThreads] = useState<readonly ReviewPinThread[]>(reviewStateSeed.threads);
  const [splitCompare, setSplitCompare] = useState<StageSplitCompareState>(reviewStateSeed.splitCompare);
  const [directorGate, setDirectorGate] = useState<DirectorApprovalGateState>(reviewStateSeed.gate);

  const openBlockingCount = useMemo(() => countOpenBlockingPins(pinThreads, directorGate.cutId), [directorGate.cutId, pinThreads]);
  const exportEligibility = useMemo(
    () => evaluateExportEligibility(directorGate, splitCompare.afterStage.checksumSha256, pinThreads),
    [directorGate, pinThreads, splitCompare.afterStage.checksumSha256],
  );

  // ④ 원화 1장 2D 파츠 리깅 · 팔레트 잠금 상태
  const [celMode, setCelMode] = useState<CelShadingMode>("3-tone");
  const rigPaletteSeed = useMemo(() => createSampleCharacterRigAndPalette(celMode), [celMode]);
  const rigResult = useMemo(() => buildSingleArt2dRigManifest(rigPaletteSeed.rigInput), [rigPaletteSeed.rigInput]);
  const [selectedExpression, setSelectedExpression] = useState<ExpressionPresetId>("neutral");
  const [cutSamples, setCutSamples] = useState<readonly EpisodeCutColorSample[]>(() => createSampleCharacterRigAndPalette("3-tone").cutSamples);
  const paletteAudit = useMemo(() => auditEpisodePaletteConsistency(rigPaletteSeed.palette, cutSamples), [cutSamples, rigPaletteSeed.palette]);
  const activeExpr = useMemo(() => rigResult.manifest?.expressionPresets.find((p) => p.id === selectedExpression) ?? rigResult.manifest?.expressionPresets[0] ?? null, [rigResult.manifest, selectedExpression]);

  // WAI-ARIA 키보드 탐색: 수정키 가드 + Left/Right/Up/Down + Home/End
  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    setActiveTab(TABS[nextIndex].id);
    tabRefs.current[nextIndex]?.focus();
  };

  const handleIncrementalRebuild = (): void => {
    const nextRev = dagRevision + 1;
    const targetNodeId = `${selectedCutForEdit}:bg3d-layout`;
    const plan = planIncrementalDagRebuild(activeDag, [targetNodeId], { [targetNodeId]: { revision: nextRev, cameraOffsetDeg: nextRev * 2 } });
    if (!plan.ok) { announceSecurityBlock(`증분 재빌드 차단: ${plan.errors.join(" ")}`); return; }
    setDagRevision(nextRev);
    setRebuildPlan(plan);
    announceRoutine(`${selectedCutForEdit} 3D 배치 수정 반영: 하위 ${plan.dirtyNodeIds.length}개 노드만 재빌드하고 나머지 ${plan.unaffectedCutIds.length}개 컷(${Math.round(plan.savedWorkRatio * 100)}%)을 보존했습니다.`);
  };

  const handleAppendPatch = (): void => {
    if (!stagePlan) return;
    const preset = PATCH_PRESETS[selectedRegion];
    const result = appendSurgicalRegionPatch(patchStack, stagePlan, {
      cutId: preset.cutId, regionKind: selectedRegion, targetMaskId: preset.maskId, normalizedBox: preset.box,
      featherPx: 8, promptInstruction: preset.instruction, preserveDepthLock: true, preserveNormalLock: true, noTrainRequired: true,
    });
    if (!result.ok || !result.addedEntry) { announceSecurityBlock(`부분 패치 차단: ${result.errors.map((e) => e.message).join(" ")}`); return; }
    setPatchStack(result.stack);
    announceRoutine(`${result.addedEntry.cutId} ${selectedRegion} 패치(${result.addedEntry.patchId}) 적용 완료 · 비파괴 보존 면적 ${Math.round(result.addedEntry.preservedAreaRatio * 100)}%.`);
  };

  const handleRollbackPatch = (): void => {
    const result = rollbackSurgicalPatch(patchStack);
    if (!result.ok) { announceSecurityBlock(result.errors[0]?.message ?? "롤백할 활성 패치가 없습니다."); return; }
    setPatchStack(result.stack);
    announceRoutine(`최신 패치(${result.rolledBackPatchIds.join(", ")})를 해시 이벤트 로그에 기록하며 롤백했습니다. 활성 패치 ${result.stack.activeCount}건.`);
  };

  const handleReissueLink = (nextScope: ReviewLinkScope): void => {
    setLinkScope(nextScope);
    if (!hasValidSigningSecret || !signingSecret) {
      announceSecurityBlock("서명 키가 주입되지 않아 클라이언트 자체 리뷰 토큰 발급을 Fail-Closed 차단했습니다(서버 KMS 연동 필요).");
      return;
    }
    const issued = issueEphemeralReviewLink({
      episodeId: directorGate.episodeId, cutIds: ["cut-01", "cut-02", "cut-03"],
      viewerId: nextScope === "director-approve" ? "director-han-01" : "pd-kim-02",
      viewerDisplayName: nextScope === "director-approve" ? "한지윤 총감독" : "김서연 담당 PD",
      scope: nextScope, issuedAtMs: nowProvider(), ttlMinutes: 120, signingSecret, noTrainWatermark: true,
    });
    if (!issued.ok) { announceSecurityBlock(`링크 발급 차단: ${issued.errors.join(" ")}`); return; }
    if (reviewLink?.jti) {
      setRevokedLinkIds((prev) => new Set([...prev, reviewLink.jti]));
    }
    setReviewLink(issued);
    announceRoutine(`로컬 시뮬레이션 만료 링크를 회전 발급했습니다(이전 jti 폐기 · ${issued.watermarkText}).`);
  };

  const handleAddSamplePin = (): void => {
    if (!hasValidSigningSecret || !signingSecret || !reviewLink) {
      announceSecurityBlock("검증 가능한 서명 세션이 없어 핀 작성을 Fail-Closed 차단했습니다.");
      return;
    }
    const nowMs = nowProvider();
    const verification = verifyEphemeralReviewLink(reviewLink.token, signingSecret, nowMs, "pin-comment", revokedLinkIds, { targetCutId: "cut-02" });
    const result = addReviewPinThread(pinThreads, { cutId: "cut-02", x: 0.44, y: 0.36, category: "color", body: "창가 반사광 하이라이트를 10% 낮춰 눈매 집중도를 높여 주세요.", isBlocking: false, createdAtMs: nowMs }, verification);
    if (!result.ok) { announceSecurityBlock(`핀 작성 차단: ${result.error ?? "권한 부족"}`); return; }
    setPinThreads(result.threads);
    announceRoutine(`좌표 핀 코멘트를 등록했습니다(총 ${result.threads.length}건).`);
  };

  const handleResolvePin = (pinId: string): void => {
    if (!hasValidSigningSecret || !signingSecret || !reviewLink) {
      announceSecurityBlock("검증 가능한 서명 세션이 없어 핀 해결을 Fail-Closed 차단했습니다.");
      return;
    }
    const verification = verifyEphemeralReviewLink(reviewLink.token, signingSecret, nowProvider(), "pin-comment", revokedLinkIds);
    const result = resolveReviewPinThread(pinThreads, pinId, verification);
    if (!result.ok) { announceSecurityBlock(`핀 해결 차단: ${result.error ?? "권한 부족"}`); return; }
    setPinThreads(result.threads);
    announceRoutine(`핀 ${pinId}을 해결 완료 상태로 전환했습니다.`);
  };

  const handleSubmitForReview = (): void => {
    if (!hasValidSigningSecret || !signingSecret || !reviewLink) {
      announceSecurityBlock("검증 가능한 서명 세션이 없어 검수 회부를 Fail-Closed 차단했습니다.");
      return;
    }
    const nowMs = nowProvider();
    const verification = verifyEphemeralReviewLink(reviewLink.token, signingSecret, nowMs, "pin-comment", revokedLinkIds);
    const result = transitionDirectorApprovalGate(directorGate, {
      action: "submit-for-review", verification, currentChecksumSha256: splitCompare.afterStage.checksumSha256,
      threads: pinThreads, note: "PD 검수 단계로 회부", atMs: nowMs,
    });
    if (!result.ok) { announceSecurityBlock(`검수 회부 차단: ${result.error ?? "상태 전이 불가"}`); return; }
    setDirectorGate(result.state);
    announceRoutine("컷이 PD 검수 단계(in-pd-review)로 전환되었습니다.");
  };

  const handleDirectorApprove = (): void => {
    if (!hasValidSigningSecret || !signingSecret || !reviewLink) {
      announceSecurityBlock("서명 키가 주입되지 않아 클라이언트 자체 총감독 승인을 Fail-Closed 차단했습니다.");
      return;
    }
    const nowMs = nowProvider();
    const verification = verifyEphemeralReviewLink(reviewLink.token, signingSecret, nowMs, "director-approve", revokedLinkIds);
    const result = transitionDirectorApprovalGate(directorGate, {
      action: "approve-release", verification, currentChecksumSha256: splitCompare.afterStage.checksumSha256,
      threads: pinThreads, splitCompare, note: "공정 스플릿 대조 및 체크섬 검증 완료 후 최종 승인", atMs: nowMs,
    });
    if (!result.ok) { announceSecurityBlock(`승인 차단: ${result.error ?? "조건 미충족"}`); return; }
    setDirectorGate(result.state);
    announceRoutine("인간 총감독 최종 승인이 완료되어 출고 게이트가 열렸습니다.");
  };

  const handleCelModeChange = (nextMode: CelShadingMode): void => {
    setCelMode(nextMode);
    setCutSamples(createSampleCharacterRigAndPalette(nextMode).cutSamples);
    announceRoutine(`셀 셰이딩 감사 기준을 ${nextMode === "2-tone" ? "2단" : "3단"} 모드로 전환했습니다.`);
  };

  const handleApplyBatchPaletteFix = (): void => {
    if (paletteAudit.batchCorrectionPlan.items.length === 0) {
      announceRoutine("보정할 팔레트 드리프트 항목이 없습니다.");
      return;
    }
    setCutSamples(applyBatchPaletteCorrection(cutSamples, paletteAudit));
    announceRoutine(`에피소드 팔레트 드리프트 ${paletteAudit.batchCorrectionPlan.items.length}건을 공식 팔레트 기준으로 1클릭 일괄 보정했습니다.`);
  };

  return (
    <section aria-label="제작·연출 통합 스튜디오 패널" style={CALM_ATELIER_VARS} className={`rounded-2xl border border-line bg-panel p-4 text-fg [word-break:keep-all] ${className}`}>
      <header className="space-y-1 border-b border-line pb-3">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-0.5 text-[11px] font-semibold text-fg-2">
          <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          <span>로컬 우선 · AI 비학습 잠금 · 비파괴 제작 파이프라인</span>
        </div>
        <h2 className="text-base font-bold text-fg">해시 DAG 타임라인 · 3D 부분 패치 · 무설치 핀 리뷰 · 2D 리깅·팔레트 잠금</h2>
        <p className="text-xs text-fg-2">수정 컷만 국소 재빌드하고 24fps OTIO 스토리보드로 전환하며, 3D 부분 패치·링크 핀 리뷰·2D 리깅과 컷 간 팔레트 잠금을 한 화면에서 제어합니다.</p>
      </header>

      <div role="tablist" aria-label="제작·연출 통합 도구 탭" className="mt-3 grid grid-cols-1 gap-1.5 rounded-xl border border-line bg-canvas p-1.5 sm:grid-cols-2 lg:grid-cols-4">
        {TABS.map((tab, index) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => { tabRefs.current[index] = el; }}
              id={`${uid}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${uid}-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, index)}
              className={`${TAB_BTN} ${selected ? TAB_SELECTED : TAB_IDLE}`}
            >
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div role="status" aria-live="polite" data-testid="studio-dag-patch-live-status" className="mt-3 rounded-lg border border-line bg-card px-3 py-2 text-xs text-fg-2">
        {liveMessage}
      </div>
      {securityAlert && (
        <div role="alert" aria-live="assertive" data-testid="studio-dag-patch-security-alert" className="mt-2 rounded-lg border border-bad/40 bg-bad-soft px-3 py-2 text-xs font-semibold text-bad">
          {securityAlert}
        </div>
      )}

      {/* 탭 1: 5단계 해시 DAG · OTIO 24fps 듀얼 타임라인 */}
      <div id={`${uid}-panel-dag-otio`} role="tabpanel" aria-labelledby={`${uid}-tab-dag-otio`} hidden={activeTab !== "dag-otio"} className="mt-4 space-y-3">
        <div className="rounded-xl border border-line bg-card p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-fg"><GitBranch className="h-4 w-4 text-accent" aria-hidden="true" /><span>5단계 해시 DAG 증분 재빌드 플래너</span></div>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={`${uid}-cut-select`} className="text-xs text-fg-2">수정 대상 컷</label>
              <select id={`${uid}-cut-select`} value={selectedCutForEdit} onChange={(e) => setSelectedCutForEdit(e.target.value)} className={`min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs text-fg ${FOCUS_STYLE}`}>
                {sampleTimeline.cuts.map((cut) => (<option key={cut.cutId} value={cut.cutId}>{cut.cutId} · {cut.title}</option>))}
              </select>
              <button type="button" onClick={handleIncrementalRebuild} className={BTN_PRIMARY}>3D 배치 수정·국소 재빌드</button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
            <div className="rounded-lg border border-line bg-canvas px-2.5 py-2"><div className="text-[11px] text-fg-3">전체 공정 노드</div><div className="font-bold tabular-nums text-fg">{activeDag.orderedNodes.length}노드 ({PRODUCTION_STAGES.length}단계)</div></div>
            <div data-testid="dag-dirty-count" className="rounded-lg border border-line bg-canvas px-2.5 py-2"><div className="text-[11px] text-fg-3">국소 재빌드 대상</div><div className="font-bold tabular-nums text-fg">{rebuildPlan ? `${rebuildPlan.dirtyNodeIds.length}노드` : "0노드 (최신)"}</div></div>
            <div className="rounded-lg border border-good/40 bg-good-soft px-2.5 py-2 text-good"><div className="text-[11px] opacity-85">보존된 작업 비율</div><div className="font-bold tabular-nums">{rebuildPlan ? `${Math.round(rebuildPlan.savedWorkRatio * 100)}%` : "100%"}</div></div>
            <div data-testid="dag-root-hash" className="rounded-lg border border-line bg-canvas px-2.5 py-2"><div className="text-[11px] text-fg-3">루트 DAG 해시</div><div className="font-mono text-[11px] font-semibold tabular-nums text-fg">{activeDag.rootGraphHash.slice(0, 12)}</div></div>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-fg"><Film className="h-4 w-4 text-accent" aria-hidden="true" /><span>ASWF OpenTimelineIO 24fps 스토리보드 듀얼 뷰</span></div>
              <span data-testid="otio-schema-badge" className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${otioValidation.ok ? "border-good/40 bg-good-soft text-good" : "border-bad/40 bg-bad-soft text-bad"}`}>
                {otioValidation.ok ? `Timeline.1 검증 통과 · ${otioResult.fps}fps · ${otioResult.totalFrames}프레임 (${otioResult.totalDurationSeconds}초)` : "스키마 오류"}
              </span>
            </div>
            <details className="text-xs">
              <summary className={`min-h-11 cursor-pointer select-none py-2 font-semibold text-fg-2 ${FOCUS_STYLE}`}>OTIO JSON 미리보기 ({otioResult.clipCount}개 영상 클립)</summary>
              <pre className="max-h-44 overflow-auto overscroll-contain rounded-lg border border-line bg-card p-2 text-[11px] text-fg-2 tabular-nums">{otioResult.json.slice(0, 900)}</pre>
            </details>
          </div>
        </div>
      </div>

      {/* 탭 2: 3D 멀티컷 Depth/Normal/ID-Mask 비파괴 부분 패치 */}
      <div id={`${uid}-panel-surgical-patch`} role="tabpanel" aria-labelledby={`${uid}-tab-surgical-patch`} hidden={activeTab !== "surgical-patch"} className="mt-4 space-y-3">
        <div className="rounded-xl border border-line bg-card p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-fg"><Box className="h-4 w-4 text-accent" aria-hidden="true" /><span>단일 3D 무대 멀티컷 패스 · append-only 부분 패치 로그</span></div>
            <span data-testid="patch-integrity-badge" className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${stackIntegrity?.ok ? "border-good/40 bg-good-soft text-good" : "border-bad/40 bg-bad-soft text-bad"}`}>
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />{stackIntegrity?.ok ? `이벤트 로그 ${stackIntegrity.verifiedEventCount}건 무결성 검증됨` : "무결성 불일치"}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
            <div className="rounded-lg border border-line bg-canvas px-2.5 py-2"><div className="text-[11px] text-fg-3">배치 카메라 컷</div><div className="font-bold tabular-nums text-fg">{stagePlan?.cutBundles.length ?? 0}컷 (Depth·Normal·ID)</div></div>
            <div className="rounded-lg border border-line bg-canvas px-2.5 py-2"><div className="text-[11px] text-fg-3">인간 제작 부품 BOM</div><div className="font-bold tabular-nums text-fg">{stagePlan?.humanBomCount ?? 0}종 권리 검증</div></div>
            <div data-testid="patch-active-count" className="rounded-lg border border-line bg-canvas px-2.5 py-2"><div className="text-[11px] text-fg-3">활성 패치 / 롤백</div><div className="font-bold tabular-nums text-fg">{patchStack.activeCount}건 / {patchStack.rolledBackCount}건</div></div>
            <div className="rounded-lg border border-line bg-canvas px-2.5 py-2"><div className="text-[11px] text-fg-3">로그 헤드 해시</div><div className="font-mono text-[11px] font-semibold tabular-nums text-fg">{patchStack.logHeadHash.slice(0, 12)}</div></div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {SURGICAL_TARGET_REGIONS.map((region) => (
              <button key={region.id} type="button" aria-pressed={selectedRegion === region.id} onClick={() => setSelectedRegion(region.id)} className={`${BTN_SECONDARY} ${selectedRegion === region.id ? "border-accent bg-accent-soft text-accent" : ""}`}>{region.labelKo}</button>
            ))}
            <button type="button" onClick={handleAppendPatch} className={BTN_PRIMARY}>선택 영역 부분 패치 추가</button>
            <button type="button" onClick={handleRollbackPatch} disabled={patchStack.activeCount === 0} className={BTN_SECONDARY}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />최신 패치 롤백</button>
          </div>
          <ul className="space-y-1.5 text-xs">
            {patchStack.entries.map((entry) => (
              <li key={entry.patchId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-2.5 py-2 tabular-nums">
                <span className="font-semibold text-fg">{entry.patchId} · {entry.cutId} ({entry.regionKind})</span>
                <span className="text-fg-2">보존 {Math.round(entry.preservedAreaRatio * 100)}% · {entry.status === "active" ? "적용 중" : "롤백됨"}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* 탭 3: 무설치 만료 링크 핀 리뷰 · 스플릿 비교 · 총감독 승인 게이트 */}
      <div id={`${uid}-panel-pin-review`} role="tabpanel" aria-labelledby={`${uid}-tab-pin-review`} hidden={activeTab !== "pin-review"} className="mt-4 space-y-3">
        <div className="rounded-xl border border-line bg-card p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-fg"><Link2 className="h-4 w-4 text-accent" aria-hidden="true" /><span>무설치 만료 리뷰 링크 · 공정 스플릿 비교 · 총감독 승인 게이트</span></div>
            <span data-testid="director-gate-badge" className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${exportEligibility.allowed ? "border-good/40 bg-good-soft text-good" : "border-warn/40 bg-warning-soft text-warn"}`}>
              {exportEligibility.allowed ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />}
              {exportEligibility.allowed ? "총감독 승인 완료 · 출고 가능" : `출고 차단 (${directorGate.status} · 미해결 핀 ${openBlockingCount}건)`}
            </span>
          </div>
          <div className="rounded-lg border border-line bg-canvas px-3 py-2 text-[11px] text-fg-2">
            {hasValidSigningSecret && reviewLink ? (
              <>
                <div><strong>로컬 시뮬레이션 워터마크:</strong> {reviewLink.watermarkText}</div>
                <div className="mt-1 font-mono tabular-nums">jti {reviewLink.jti.slice(0, 12)} · 폐기된 이전 링크 {revokedLinkIds.size}건 · 경로 프래그먼트 전용(#token)</div>
              </>
            ) : (
              <div><strong>서버 KMS 전용 모드(Fail-Closed):</strong> 클라이언트 번들에는 서명 키가 포함되지 않습니다. 토큰 발급·핀 변경·총감독 승인은 서버 인증 세션 연동 시 활성화됩니다.</div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {(["view-only", "pin-comment", "director-approve"] as const).map((scope) => (
              <button key={scope} type="button" aria-pressed={linkScope === scope} onClick={() => handleReissueLink(scope)} className={`${BTN_SECONDARY} ${linkScope === scope ? "border-accent bg-accent-soft text-accent" : ""}`}>
                {scope === "view-only" ? "열람 전용 링크" : scope === "pin-comment" ? "핀 코멘트 링크" : "총감독 승인 링크"}
              </button>
            ))}
            <button type="button" onClick={handleAddSamplePin} className={BTN_SECONDARY}>좌표 핀 코멘트 추가</button>
            <button type="button" onClick={handleSubmitForReview} className={BTN_SECONDARY}>PD 검수 회부</button>
            <button type="button" onClick={handleDirectorApprove} className={BTN_PRIMARY}><UserCheck className="h-3.5 w-3.5" aria-hidden="true" />총감독 최종 승인</button>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-2.5 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={`${uid}-split-slider`} className="flex items-center gap-1.5 font-semibold text-fg">
                <SlidersHorizontal className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                <span>공정 전후 스플릿 비교 ({splitCompare.beforeStage.revisionLabel} vs {splitCompare.afterStage.revisionLabel})</span>
              </label>
              <span data-testid="split-percent-readout" className="font-bold tabular-nums text-fg">이전 {splitCompare.beforeVisibilityPercent}% / 이후 {splitCompare.afterVisibilityPercent}%</span>
            </div>
            <input id={`${uid}-split-slider`} type="range" min={0} max={100} value={splitCompare.beforeVisibilityPercent} onChange={(e) => setSplitCompare((prev) => updateSplitCompareSlider(prev, Number(e.target.value) / 100))} className={`min-h-11 w-full cursor-pointer accent-accent ${FOCUS_STYLE}`} />
          </div>
          <ul className="space-y-1.5 text-xs">
            {pinThreads.map((pin) => (
              <li key={pin.pinId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-2.5 py-2">
                <div><span className="font-semibold text-fg tabular-nums">{pin.pinId} ({pin.x}, {pin.y})</span> <span className="text-fg-2">{pin.messages[0]?.body}</span></div>
                {pin.status === "open" ? (
                  <button type="button" onClick={() => handleResolvePin(pin.pinId)} className={BTN_SECONDARY}>핀 해결 처리</button>
                ) : (
                  <span className="rounded-full border border-good/40 bg-good-soft px-2 py-0.5 text-[11px] font-semibold text-good">해결 완료</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* 탭 4: 원화 1장 2D 파츠 리깅 · 컷 간 팔레트 잠금 */}
      <div id={`${uid}-panel-rig-palette`} role="tabpanel" aria-labelledby={`${uid}-tab-rig-palette`} hidden={activeTab !== "rig-palette"} className="mt-4 space-y-3">
        <div className="rounded-xl border border-line bg-card p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-fg"><Palette className="h-4 w-4 text-accent" aria-hidden="true" /><span>원화 1장 2D 파츠 자동 리깅 · 컷 간 캐릭터 팔레트 잠금</span></div>
            <div className="flex items-center gap-1.5 text-xs"><Lock className="h-3.5 w-3.5 text-accent" aria-hidden="true" /><span className="font-semibold tabular-nums text-fg">파츠 {rigResult.manifest?.orderedParts.length ?? 0}개 · 정점 {rigResult.manifest?.totalVertices ?? 0} · 삼각형 {rigResult.manifest?.totalTriangles ?? 0}</span></div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {rigResult.manifest?.expressionPresets.map((preset) => (
              <button key={preset.id} type="button" aria-pressed={selectedExpression === preset.id} onClick={() => setSelectedExpression(preset.id)} className={`${BTN_SECONDARY} ${selectedExpression === preset.id ? "border-accent bg-accent-soft text-accent" : ""}`}>{preset.labelKo}</button>
            ))}
          </div>
          {activeExpr && (
            <div className="rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-fg-2 tabular-nums">
              선택 표정({activeExpr.labelKo}): 눈 개폐 {activeExpr.parameters.eyeOpenLeft} · 입 열림 {activeExpr.parameters.mouthOpen} · 고개 기울기 {activeExpr.parameters.headTiltDeg}°
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <div className="flex flex-wrap items-center gap-2">
              {(["2-tone", "3-tone"] as const).map((mode) => (
                <button key={mode} type="button" aria-pressed={celMode === mode} onClick={() => handleCelModeChange(mode)} className={`${BTN_SECONDARY} ${celMode === mode ? "border-accent bg-accent-soft text-accent" : ""}`}>{mode === "2-tone" ? "셀 2단 셰이딩" : "셀 3단 셰이딩"}</button>
              ))}
              <button type="button" onClick={handleApplyBatchPaletteFix} disabled={paletteAudit.driftViolationCount === 0} className={BTN_PRIMARY}>1클릭 팔레트 일괄 보정 ({paletteAudit.driftViolationCount}건)</button>
            </div>
            <span data-testid="palette-drift-badge" className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${paletteAudit.driftViolationCount === 0 ? "border-good/40 bg-good-soft text-good" : "border-bad/40 bg-bad-soft text-bad"}`}>
              드리프트 {paletteAudit.driftViolationCount}건 · 최대 ΔE00 {paletteAudit.maxObservedDeltaE} · 예외 컷 {paletteAudit.exemptedCutCount}컷
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
            {(["skin", "hair", "outfit"] as const).map((zoneId) => {
              const zone = rigPaletteSeed.palette.zones[zoneId];
              return (
                <div key={zoneId} className="rounded-lg border border-line bg-canvas p-2.5 space-y-1.5">
                  <div className="font-semibold text-fg">{zone.labelKo} 잠금 팔레트</div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-5 w-5 rounded border border-line" style={{ backgroundColor: formatOklchCss(zone.ramp.baseOklch) }} aria-hidden="true" />
                    <span className="h-5 w-5 rounded border border-line" style={{ backgroundColor: formatOklchCss(zone.ramp.shadowOklch) }} aria-hidden="true" />
                    {zone.ramp.highlightOklch && (<span className="h-5 w-5 rounded border border-line" style={{ backgroundColor: formatOklchCss(zone.ramp.highlightOklch) }} aria-hidden="true" />)}
                    <span className="font-mono text-[11px] tabular-nums text-fg-2">{zone.ramp.baseHex} / {zone.ramp.shadowHex}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
