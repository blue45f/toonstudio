/**
 * ToonStudio 프로덕션 안전망 · 6축 스토리 닥터 · 플랫폼 심의/유출 채증 · 굿즈 칼선/연출/견적/한손 매크로 통합 패널.
 * Calm Atelier 의미 토큰 전용 · WAI-ARIA 4탭(방향키/Home/End + 수정키 가드 + hidden 마운트) · 심각도별 alert/status.
 */

import {
  AlertTriangle, BookOpen, Calculator, Camera, CheckCircle2, Fingerprint,
  Keyboard, Lock, PenTool, RotateCcw, Scissors, ShieldCheck,
} from "lucide-react";
import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from "react";

import {
  acquireAssetCheckoutLock, createCutRedlineWorkspace, createProtectedBinaryAsset,
  createRedlinePatchProposal, reviewRedlinePatchProposal, rollbackAssetToSnapshot,
  saveProtectedBinaryAsset, type CutRedlineWorkspace, type ProtectedBinaryAssetState,
} from "./asset-checkout-lock-and-redline-patch";
import {
  CINEMATOGRAPHY_PRESETS, EXPRESSIVE_MOTION_PRESETS, MERCH_PRODUCT_SPECS,
  ONE_HAND_KOREAN_MACRO_PROFILES, calculateOutsourceQuoteKrw, compileMerchDiecutPackage,
  composeCinematographyRecipe, resolveExpressiveMotionPreset,
  type ExpressiveMotionId, type MerchProductKind, type OneHandMacroBankId, type OutsourceStageKind,
} from "./merch-diecut-and-cinematography-presets";
import {
  AGE_RATING_LABELS_KO, PLATFORM_LABELS_KO, compareAndCollectLeakEvidence,
  computePerceptualGridFingerprint, runPlatformCompliancePreflight,
  type TargetAgeRating, type TargetSerializationPlatform,
} from "./platform-rating-and-leak-forensics";
import {
  diagnoseStoryManuscript, extractScriptAssetBreakdown, getDesireQuestionCardsByAct,
  type StoryCutInput, type StoryManuscriptInput,
} from "./story-doctor-and-script-breakdown";

export type SafetyMerchTabId = "lock-redline" | "story-doctor" | "compliance-forensics" | "merch-presets";
export interface StudioProductionSafetyAndMerchPanelProps {
  readonly initialTab?: SafetyMerchTabId;
  readonly nowProvider?: () => number;
  readonly className?: string;
}

interface LiveBannerState {
  readonly tone: "info" | "error";
  readonly textKo: string;
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-[Highlight]";
const SELECTED_FORCED_COLORS =
  "forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:border-[Highlight] forced-colors:border-2 forced-colors:[forced-color-adjust:none]";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:duration-0 motion-reduce:transform-none motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
const BTN_SOLID = `${BTN_BASE} border-accent bg-accent text-on-accent hover:bg-accent-2 ${SELECTED_FORCED_COLORS}`;
const BTN_OUTLINE = `${BTN_BASE} border-line bg-card text-fg hover:border-line-strong hover:bg-raised`;
const BTN_ACTIVE = `${BTN_BASE} border-accent bg-accent-soft text-accent ${SELECTED_FORCED_COLORS}`;

const TABS: readonly { readonly id: SafetyMerchTabId; readonly labelKo: string }[] = Object.freeze([
  { id: "lock-redline", labelKo: "에셋 잠금·레드라인" },
  { id: "story-doctor", labelKo: "6축 스토리 닥터·브레이크다운" },
  { id: "compliance-forensics", labelKo: "심의·유출 채증" },
  { id: "merch-presets", labelKo: "굿즈 칼선·연출/견적/한손 매크로" },
]);

const DEMO_MANUSCRIPT: StoryManuscriptInput = Object.freeze({
  episodeTitle: "14화 — 빗속의 시계탑 열쇠",
  episodeNumber: 14,
  protagonistName: "서연",
  coreDesireKo: "자정 전 시계탑 금고에서 사라진 원본 열쇠를 되찾기",
  cuts: Object.freeze<readonly StoryCutInput[]>([
    { cutNumber: 1, sceneHeading: "S#1. 시계탑 앞 (비)", shotType: "establishing", visualActionKo: "빗줄기 아래 서연이 회중시계를 쥔 채 잠긴 철문을 올려다본다.", dialogues: [{ speaker: "서연", textKo: "자정 전에 열쇠를 되찾아야 해. 실패하면 동생 기록이 사라져." }], tensionLevel: 5, tags: ["hook", "stakes"] },
    { cutNumber: 2, sceneHeading: "S#1. 시계탑 현관 (밤)", shotType: "medium", visualActionKo: "경비 책임자 진우가 손전등을 비추며 입구를 가로막는다.", dialogues: [{ speaker: "진우", textKo: "허가증 없이는 누구도 못 들어갑니다. 돌아가세요." }, { speaker: "서연", textKo: "잠깐만요, 안쪽에 어제 떨어진 문양 흔적이 남아 있어요. 지금 바로 확인하지 않으면 내일 새벽에 전부 폐기된단 말이에요!" }], tensionLevel: 6, tags: ["obstacle"] },
    { cutNumber: 3, sceneHeading: "S#2. 계단실 (밤)", shotType: "medium", visualActionKo: "서연이 망설이다가 비상 계단 손잡이를 직접 잡는다.", dialogues: [{ speaker: "서연", textKo: "여기서 물러설 순 없어…" }], narrationKo: "계단실 위층에서는 이미 누군가 금고를 먼저 열려 하고 있었다.", tensionLevel: 7, tags: ["active-choice", "inner-conflict", "subtext"] },
    { cutNumber: 4, sceneHeading: "S#2. 금고 문 앞 (밤)", shotType: "medium", visualActionKo: "열쇠 구멍에 낯선 붉은 실이 끼어 있다.", dialogues: [], tensionLevel: 6, gutterWeight: "breath", tags: ["foreshadow"] },
    { cutNumber: 5, sceneHeading: "S#3. 종탑 내부 (밤)", shotType: "closeup", visualActionKo: "문 너머에서 들린 발소리에 서연의 눈빛이 굳는다.", dialogues: [{ speaker: "낯선 인물", textKo: "늦었어, 서연. 사실은 열쇠가 처음부터 여기 없었거든?" }], tensionLevel: 9, tags: ["setback", "twist", "cliffhanger", "reaction"] },
  ]),
});

const DEFAULT_SCRIPT_TEXT = [
  "S#1. 구시가지 시계탑 앞 (비)",
  "[소품: 회중시계, 우산] 서연이 빗속에서 잠긴 문을 노려본다.",
  "서연: 자정 전에 열쇠를 되찾아야 해.",
  "진우: 출입 금지 구역입니다. 서류를 확인하겠습니다.",
  "S#2. 종탑 내부 금고실 (밤)",
  "[소품: 열쇠, 손전등, 편지] 서연이 금고 바닥의 편지를 집어 든다.",
  "서연: 이건… 진우 씨 필체잖아?",
  "진우: 처음부터 당신이 오길 기다렸습니다.",
].join("\n");

function buildDemoPatternRgba(width: number, height: number, salt: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const cellX = Math.floor((x / width) * 8);
      const cellY = Math.floor((y / height) * 8);
      const base = x < width / 2 && y < height / 2
        ? 40 + ((x * 5 + y * 3 + salt) % 140)
        : x >= width / 2 && y < height / 2
          ? 20 + ((cellX * 29 + cellY * 41 + salt * 7) % 210)
          : 90 + (((x ^ y) * 3 + salt) % 130);
      buf[idx] = (base + 18) & 255; buf[idx + 1] = (base + 42) & 255; buf[idx + 2] = (base + 84) & 255; buf[idx + 3] = 255;
    }
  }
  return buf;
}

function cropTopRightRgba(src: Uint8ClampedArray, srcW: number, srcH: number): { width: number; height: number; rgba: Uint8ClampedArray } {
  const x0 = Math.floor(srcW / 2);
  const cw = srcW - x0;
  const ch = Math.floor(srcH / 2);
  const out = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y += 1) {
    for (let x = 0; x < cw; x += 1) {
      const s = (y * srcW + (x0 + x)) * 4;
      const d = (y * cw + x) * 4;
      out[d] = src[s]; out[d + 1] = src[s + 1]; out[d + 2] = src[s + 2]; out[d + 3] = src[s + 3];
    }
  }
  return { width: cw, height: ch, rgba: out };
}

function buildDemoCharacterSpriteRgba(width: number, height: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  const cx = width / 2; const cy = height / 2; const rx = width * 0.28; const ry = height * 0.3;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) {
        const idx = (y * width + x) * 4;
        buf[idx] = 44; buf[idx + 1] = 88; buf[idx + 2] = 68; buf[idx + 3] = 255;
      }
    }
  }
  return buf;
}

export function StudioProductionSafetyAndMerchPanel(props: StudioProductionSafetyAndMerchPanelProps): ReactElement {
  const uid = useId();
  const resolveNowMs = props.nowProvider ?? Date.now;
  const [sessionOpenedAtMs] = useState<number>(() => Math.max(1_000, Math.trunc(resolveNowMs())));
  const [activeTab, setActiveTab] = useState<SafetyMerchTabId>(props.initialTab ?? "lock-redline");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [stepTick, setStepTick] = useState<number>(1);
  const [liveBanner, setLiveBanner] = useState<LiveBannerState>({
    tone: "info",
    textKo: "프로덕션 안전망 · 6축 스토리 닥터 · 심의·채증 · 굿즈/연출 파이프라인이 준비되었습니다.",
  });

  const [assetState, setAssetState] = useState<ProtectedBinaryAssetState>(() => {
    const initial = createProtectedBinaryAsset({
      assetId: "ep14-cut03-master-psd", assetKind: "psd-master", assetLabelKo: "14화 3컷 캐릭터·배경 통합 원본",
      initialAuthorId: "artist-minji", createdAtMs: sessionOpenedAtMs, initialSummaryKo: "선화·밑색 1차 기준 저장",
      initialPayload: { layers: ["line", "base", "bg3d"], palette: "rain-dusk" },
    });
    return acquireAssetCheckoutLock(initial, {
      lockOwnerId: "artist-minji", lockOwnerNameKo: "김민지(메인 작화)", expectedRevision: 1,
      nowMs: sessionOpenedAtMs + 1_000, ttlMs: 1_800_000, nonce: "init-lock",
    }).nextState;
  });

  const [redlineWorkspace, setRedlineWorkspace] = useState<CutRedlineWorkspace>(() =>
    createCutRedlineWorkspace({ cutId: "ep14-cut-03", cutRevision: 2, cutPayload: { expression: "neutral", rimLight: "soft" } }),
  );
  const [selectedAct, setSelectedAct] = useState<1 | 2 | 3 | 4>(1);
  const [scriptText, setScriptText] = useState<string>(DEFAULT_SCRIPT_TEXT);
  const [targetRating, setTargetRating] = useState<TargetAgeRating>("age-12");
  const [targetPlatform, setTargetPlatform] = useState<TargetSerializationPlatform>("kr-portal-webtoon");
  const [leakScenario, setLeakScenario] = useState<"full" | "crop" | "unrelated">("crop");
  const [merchKind, setMerchKind] = useState<MerchProductKind>("diecut-sticker");
  const [merchDpi, setMerchDpi] = useState<number>(300);
  const [selectedCinemaId, setSelectedCinemaId] = useState<string>(CINEMATOGRAPHY_PRESETS[0].presetId);
  const [selectedMotionId, setSelectedMotionId] = useState<ExpressiveMotionId>("hesitant-approach");
  const [quoteCutCount, setQuoteCutCount] = useState<number>(60);
  const [quoteStage, setQuoteStage] = useState<OutsourceStageKind>("lineart");
  const [quoteDays, setQuoteDays] = useState<number>(5);
  const [quoteRevisions, setQuoteRevisions] = useState<number>(2);
  const [macroBank, setMacroBank] = useState<OneHandMacroBankId>("dialogue-balloon");
  const [lastMacroOutput, setLastMacroOutput] = useState<string>("왼쪽 한손 키를 누르면 한글 대사·효과음이 즉시 삽입됩니다.");

  const storyDiagnosis = useMemo(() => diagnoseStoryManuscript(DEMO_MANUSCRIPT), []);
  const actCards = useMemo(() => getDesireQuestionCardsByAct(selectedAct), [selectedAct]);
  const scriptBreakdown = useMemo(() => {
    try { return extractScriptAssetBreakdown(scriptText); } catch { return null; }
  }, [scriptText]);

  const complianceReport = useMemo(
    () => runPlatformCompliancePreflight({
      episodeId: "ep-14", targetRating, targetPlatform,
      cuts: [
        { cutNumber: 2, dialogueKo: "당장 꺼져! 칼로 위협하지 마!", visualDescriptionKo: "어두운 골목에서 상대가 흉기를 겨누고 피가 흐르는 장면" },
        { cutNumber: 4, dialogueKo: "주방에서 당근 썰다 손이 살짝 베였네.", visualDescriptionKo: "주방 요리 중 붕대 치료를 하는 일상 장면" },
        { cutNumber: 6, dialogueKo: "교복 입은 학생이 옥상에서 담배를 피운다.", visualDescriptionKo: "고등학생 교복 차림의 흡연 실루엣" },
      ],
      externalAssets: [
        { assetId: "bg-clocktower-01", assetNameKo: "시계탑 3D 배경(자체 제작)", licenseKind: "original", usedInCutNumbers: [1, 2] },
        { assetId: "prop-texture-nc", assetNameKo: "무료 벽돌 텍스처(비상업)", licenseKind: "non-commercial", usedInCutNumbers: [3] },
      ],
    }),
    [targetRating, targetPlatform],
  );

  const forensicsResult = useMemo(() => {
    const originalRgba = buildDemoPatternRgba(32, 32, 11);
    const registered = computePerceptualGridFingerprint({
      workId: "work-clocktower", episodeId: "ep-14", cutId: "cut-05", ownerNameKo: "스튜디오 서화",
      width: 32, height: 32, rgba: originalRgba, registeredAtMs: sessionOpenedAtMs,
    });
    const suspect = leakScenario === "full"
      ? { width: 32, height: 32, rgba: originalRgba, url: "https://reupload.example/full/ep14-cut05" }
      : leakScenario === "crop"
        ? { ...cropTopRightRgba(originalRgba, 32, 32), url: "https://shorts.example/crop/ep14-cut05" }
        : { width: 32, height: 32, rgba: buildDemoPatternRgba(32, 32, 173), url: "https://other.example/unrelated" };
    return compareAndCollectLeakEvidence({
      registeredRecords: [registered], suspectWidth: suspect.width, suspectHeight: suspect.height,
      suspectRgba: suspect.rgba, suspectUrl: suspect.url, suspectPlatformKo: "외부 커뮤니티 재업로드 채널",
      collectorId: "forensics-bot-01", capturedAtMs: sessionOpenedAtMs + 600_000,
    });
  }, [sessionOpenedAtMs, leakScenario]);

  const merchResult = useMemo(() => {
    const dim = merchDpi >= 300 ? 96 : 64;
    return compileMerchDiecutPackage({
      productKind: merchKind, widthPx: dim, heightPx: dim, rgba: buildDemoCharacterSpriteRgba(dim, dim),
      sourceDpi: merchDpi, cutOffsetMm: MERCH_PRODUCT_SPECS[merchKind].defaultCutOffsetMm, bleedMm: 3,
    });
  }, [merchKind, merchDpi]);

  const activeCinemaPreset = CINEMATOGRAPHY_PRESETS.find((item) => item.presetId === selectedCinemaId) ?? CINEMATOGRAPHY_PRESETS[0];
  const cinemaRecipe = useMemo(() => composeCinematographyRecipe(activeCinemaPreset.params), [activeCinemaPreset]);
  const activeMotionPreset = useMemo(() => resolveExpressiveMotionPreset(selectedMotionId) ?? EXPRESSIVE_MOTION_PRESETS[0], [selectedMotionId]);
  const outsourceQuote = useMemo(
    () => calculateOutsourceQuoteKrw({ cutCount: quoteCutCount, stageKind: quoteStage, turnaroundDays: quoteDays, revisionRounds: quoteRevisions }),
    [quoteCutCount, quoteStage, quoteDays, quoteRevisions],
  );

  const nextActionNowMs = (): number => Math.max(sessionOpenedAtMs + stepTick * 1_000, Math.trunc(resolveNowMs()) + stepTick * 1_000);

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = TABS[nextIndex];
    setActiveTab(nextTab.id);
    tabRefs.current[nextIndex]?.focus();
    setLiveBanner({ tone: "info", textKo: `${nextTab.labelKo} 탭으로 이동했습니다.` });
  };

  const handleSimulateConflictSave = (): void => {
    const result = saveProtectedBinaryAsset(assetState, {
      actorId: "assistant-jinho", lockToken: "chk_concurrent_other_user_token", expectedRevision: assetState.currentRevision,
      nowMs: nextActionNowMs(), summaryKo: "조수 진호 배경 채색 수정본",
      nextPayload: { layers: ["line", "base", "bg3d-alt"], palette: "noon" },
    });
    setAssetState(result.nextState); setStepTick((t) => t + 1);
    setLiveBanner({ tone: result.ok ? "info" : "error", textKo: result.messageKo });
  };

  const handleAuthorizedSave = (): void => {
    const result = saveProtectedBinaryAsset(assetState, {
      actorId: "artist-minji", lockToken: assetState.activeLock?.lockToken ?? "", expectedRevision: assetState.currentRevision,
      nowMs: nextActionNowMs(), summaryKo: `메인 선화 보정 #${stepTick}`,
      nextPayload: { layers: ["line-refined", "base", "bg3d"], revisionNote: stepTick },
    });
    setAssetState(result.nextState); setStepTick((t) => t + 1);
    setLiveBanner({ tone: result.ok ? "info" : "error", textKo: result.messageKo });
  };

  const handleRollbackBaseline = (): void => {
    const result = rollbackAssetToSnapshot(assetState, {
      actorId: "artist-minji", lockToken: assetState.activeLock?.lockToken ?? "",
      snapshotId: assetState.snapshots[0].snapshotId, nowMs: nextActionNowMs(),
    });
    setAssetState(result.nextState); setStepTick((t) => t + 1);
    setLiveBanner({ tone: result.ok ? "info" : "error", textKo: result.messageKo });
  };

  const handleCreateRedline = (): void => {
    const result = createRedlinePatchProposal(redlineWorkspace, {
      annotationId: `ann-${stepTick}`, cutId: redlineWorkspace.cutId, reviewerId: "pd-han", reviewerNameKo: "한서준 PD",
      createdAtMs: nextActionNowMs(),
      polygon: [{ x: 0.25, y: 0.2 }, { x: 0.65, y: 0.2 }, { x: 0.65, y: 0.58 }, { x: 0.25, y: 0.58 }],
      commentKo: "눈빛 표정에 긴장감을 높이고 역광 하이라이트를 살짝 더해 주세요.",
    });
    setRedlineWorkspace(result.nextWorkspace); setStepTick((t) => t + 1);
    setLiveBanner({ tone: result.ok ? "info" : "error", textKo: result.messageKo });
  };

  const handleReviewPendingRedline = (decision: "approve" | "reject"): void => {
    const pending = redlineWorkspace.proposals.find((p) => p.status === "pending-director-approval");
    if (!pending) return;
    const result = reviewRedlinePatchProposal(redlineWorkspace, {
      proposalId: pending.proposalId, expectedProposalDigest: pending.proposalDigest,
      actorId: "director-kang", actorRole: "director", decision,
      expectedCutRevision: redlineWorkspace.cutRevision, decidedAtMs: nextActionNowMs(),
      noteKo: decision === "approve" ? "감독 최종 확인 후 부분 패치 승인" : "원본 표정 유지로 반려",
    });
    setRedlineWorkspace(result.nextWorkspace); setStepTick((t) => t + 1);
    setLiveBanner({ tone: result.ok ? "info" : "error", textKo: result.messageKo });
  };

  const pendingProposal = redlineWorkspace.proposals.find((p) => p.status === "pending-director-approval") ?? null;
  const scriptInputId = `${uid}-script-breakdown`;
  const quoteCutInputId = `${uid}-quote-cuts`;
  const quoteDaysInputId = `${uid}-quote-days`;
  const quoteRevInputId = `${uid}-quote-revs`;
  const quoteCutHintId = `${uid}-quote-cuts-hint`;
  const quoteDaysHintId = `${uid}-quote-days-hint`;
  const quoteRevHintId = `${uid}-quote-revs-hint`;

  return (
    <section
      aria-label="프로덕션 안전망 · 6축 스토리 닥터 · 심의 채증 · 굿즈 칼선 통합 패널"
      className={`rounded-2xl border border-line bg-panel p-4 text-fg shadow-sm [word-break:keep-all] ${props.className ?? ""}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-0.5 text-[11px] font-semibold text-fg-2">
            <ShieldCheck className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            <span>ToonStudio 제작 안전망 · 굿즈 출고 파이프라인</span>
          </div>
          <h2 className="text-base font-bold text-fg [text-wrap:balance]">
            에셋 잠금 · 6축 스토리 닥터 · 심의·채증 · 굿즈 칼선 워크벤치
          </h2>
        </div>
        {liveBanner.tone === "error" ? (
          <div role="alert" className="flex max-w-md items-start gap-1.5 rounded-xl border border-bad bg-bad-soft px-3 py-2 text-xs font-semibold text-bad [word-break:keep-all]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{liveBanner.textKo}</span>
          </div>
        ) : (
          <div role="status" aria-live="polite" className="max-w-md rounded-xl border border-line bg-card px-3 py-2 text-xs text-fg-2 [word-break:keep-all]">
            {liveBanner.textKo}
          </div>
        )}
      </header>

      <div role="tablist" aria-label="프로덕션 안전망 및 굿즈 기능 탭" className="mt-3 flex flex-wrap gap-2">
        {TABS.map((tab, index) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => { tabRefs.current[index] = el; }}
              id={`${uid}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`${uid}-panel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => { setActiveTab(tab.id); setLiveBanner({ tone: "info", textKo: `${tab.labelKo} 탭을 열었습니다.` }); }}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={isSelected ? BTN_SOLID : BTN_OUTLINE}
            >
              {tab.labelKo}
            </button>
          );
        })}
      </div>

      {/* 탭 1: 에셋 잠금 · 레드라인 */}
      <div id={`${uid}-panel-lock-redline`} role="tabpanel" aria-labelledby={`${uid}-tab-lock-redline`} tabIndex={0} hidden={activeTab !== "lock-redline"} className="mt-4 grid gap-3 md:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-line bg-card p-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg"><Lock className="h-4 w-4 text-accent" aria-hidden="true" /><span>바이너리 체크아웃 잠금 · 충돌 분기</span></h3>
            <span className="rounded-md bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent tabular-nums">r{assetState.currentRevision} · 분기 {assetState.conflictBranches.length}건</span>
          </div>
          <p className="text-xs text-fg-2">잠금 소유자: {assetState.activeLock?.lockOwnerNameKo ?? "없음"} · 누적 스냅샷 <span className="tabular-nums font-semibold">{assetState.snapshots.length}개</span></p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleAuthorizedSave} className={BTN_SOLID}>잠금 소유자 안전 저장</button>
            <button type="button" onClick={handleSimulateConflictSave} className={BTN_OUTLINE}><AlertTriangle className="h-3.5 w-3.5 text-warn" aria-hidden="true" />타 작업자 덮어쓰기 차단 시뮬레이션</button>
            <button type="button" onClick={handleRollbackBaseline} className={BTN_OUTLINE}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />기준 스냅샷 1클릭 롤백</button>
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-line bg-card p-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg"><PenTool className="h-4 w-4 text-accent" aria-hidden="true" /><span>레드라인 부분 수정 패치 루프</span></h3>
            <span className="rounded-md bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">원본 컷 r{redlineWorkspace.cutRevision} · 제안 {redlineWorkspace.proposals.length}건</span>
          </div>
          <p className="text-xs text-fg-2">{pendingProposal ? pendingProposal.actionBriefKo : "정규화 폴리곤([0..1]) 레드라인을 제안해도 감독 승인 전까지 원본 컷은 불변으로 보호됩니다."}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleCreateRedline} className={BTN_SOLID}>레드라인 수정 시안 제안</button>
            <button type="button" disabled={pendingProposal === null} onClick={() => handleReviewPendingRedline("approve")} className={BTN_ACTIVE}>감독 명시 승인</button>
            <button type="button" disabled={pendingProposal === null} onClick={() => handleReviewPendingRedline("reject")} className={BTN_OUTLINE}>제안 반려</button>
          </div>
        </div>
      </div>

      {/* 탭 2: 6축 스토리 닥터 · 4막 24블록 · 대본 브레이크다운 */}
      <div id={`${uid}-panel-story-doctor`} role="tabpanel" aria-labelledby={`${uid}-tab-story-doctor`} tabIndex={0} hidden={activeTab !== "story-doctor"} className="mt-4 space-y-4">
        <div className="rounded-xl border border-line bg-card p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold"><BookOpen className="h-4 w-4 text-accent" aria-hidden="true" /><span>6축 24항목 원고 진단 ({storyDiagnosis.episodeTitle})</span></h3>
            <span className="rounded-md bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent tabular-nums">종합 {storyDiagnosis.overallScore}점 · 처방 {storyDiagnosis.prescriptions.length}건</span>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {storyDiagnosis.axisSummaries.map((axis) => (
              <div key={axis.axisId} className="rounded-lg border border-line bg-canvas p-2.5">
                <div className="text-[11px] font-semibold text-fg-2">{axis.axisLabelKo}</div>
                <div className="mt-1 text-base font-bold text-fg tabular-nums">{axis.averageScore}점</div>
                <div className="text-[11px] text-fg-3 tabular-nums">통과 {axis.passCount}/4</div>
              </div>
            ))}
          </div>
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 표의 키보드 접근성(WCAG scrollable-region-focusable) 보장 */}
          <div role="region" aria-label="컷별 스토리 처방 목록" tabIndex={0} className={`mt-3 overflow-x-auto overscroll-x-contain rounded-lg border border-line ${FOCUS_RING}`}>
            <table className="w-full min-w-[520px] border-collapse text-left text-xs">
              <thead className="bg-raised text-fg-2">
                <tr><th className="px-3 py-2 font-semibold">대상 컷</th><th className="px-3 py-2 font-semibold">서사 축</th><th className="px-3 py-2 font-semibold">수정 처방 방향</th></tr>
              </thead>
              <tbody>
                {storyDiagnosis.prescriptions.slice(0, 5).map((rx) => (
                  <tr key={rx.prescriptionId} className="border-t border-line">
                    <td className="px-3 py-2 font-semibold tabular-nums">{rx.targetCutNumber}번 컷</td>
                    <td className="px-3 py-2 text-fg-2">{rx.axisLabelKo}</td>
                    <td className="px-3 py-2 text-fg">{rx.revisionDirectionKo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2.5 rounded-xl border border-line bg-card p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">4막 24블록 욕망 질문 카드 (발상 보조)</h3>
              <div className="flex gap-1.5">
                {([1, 2, 3, 4] as const).map((actNo) => (
                  <button key={actNo} type="button" onClick={() => setSelectedAct(actNo)} className={selectedAct === actNo ? BTN_SOLID : BTN_OUTLINE}>{actNo}막</button>
                ))}
              </div>
            </div>
            <ul className="space-y-1.5 text-xs">
              {actCards.slice(0, 3).map((card) => (
                <li key={card.blockNumber} className="rounded-lg border border-line bg-canvas p-2.5">
                  <span className="font-bold text-accent tabular-nums">#{card.blockNumber} {card.blockTitleKo}: </span>
                  <span className="text-fg">{card.guidingQuestionKo}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2.5 rounded-xl border border-line bg-card p-3.5">
            <label htmlFor={scriptInputId} className="block text-sm font-bold text-fg">대본 → 에셋 브레이크다운 추출기</label>
            <textarea id={scriptInputId} value={scriptText} onChange={(event) => setScriptText(event.target.value)} rows={4} className={`w-full rounded-lg border border-line bg-canvas p-2.5 text-xs text-fg ${FOCUS_RING}`} />
            {scriptBreakdown && (
              <p className="text-xs text-fg-2 tabular-nums">
                등장인물 {scriptBreakdown.characters.length}명 · 배경 {scriptBreakdown.backgrounds.length}종 · 소품 {scriptBreakdown.props.length}종 · 예상 {scriptBreakdown.estimatedCutCount}컷 (약 {scriptBreakdown.estimatedWorkHours}시간 / {scriptBreakdown.recommendedScheduleDays}일)
              </p>
            )}
          </div>
        </div>
      </div>

      {/* 탭 3: 플랫폼 심의 · 유출 채증 */}
      <div id={`${uid}-panel-compliance-forensics`} role="tabpanel" aria-labelledby={`${uid}-tab-compliance-forensics`} tabIndex={0} hidden={activeTab !== "compliance-forensics"} className="mt-4 space-y-4">
        <div className="space-y-3 rounded-xl border border-line bg-card p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold"><CheckCircle2 className="h-4 w-4 text-accent" aria-hidden="true" /><span>연령등급·플랫폼 문맥 심의 &amp; 라이선스 검수</span></h3>
            <span className={`rounded-md px-2.5 py-1 text-xs font-bold tabular-nums ${complianceReport.verdict === "block" ? "bg-bad-soft text-bad" : complianceReport.verdict === "advisory" ? "bg-warning-soft text-warn" : "bg-good-soft text-good"}`}>
              차단 {complianceReport.blockedCount} · 주의 {complianceReport.advisoryCount} (권장: {AGE_RATING_LABELS_KO[complianceReport.recommendedMinimumRating]})
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {(["all", "age-12", "age-15", "adult"] as const).map((rating) => (
              <button key={rating} type="button" onClick={() => setTargetRating(rating)} className={targetRating === rating ? BTN_SOLID : BTN_OUTLINE}>{AGE_RATING_LABELS_KO[rating]}</button>
            ))}
            {(["kr-portal-webtoon", "global-vertical-canvas"] as const).map((platform) => (
              <button key={platform} type="button" onClick={() => setTargetPlatform(platform)} className={targetPlatform === platform ? BTN_ACTIVE : BTN_OUTLINE}>{PLATFORM_LABELS_KO[platform]}</button>
            ))}
          </div>
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 표의 키보드 접근성(WCAG scrollable-region-focusable) 보장 */}
          <div role="region" aria-label="플랫폼 심의 및 저작권 사전 검수 결과" tabIndex={0} className={`overflow-x-auto overscroll-x-contain rounded-lg border border-line ${FOCUS_RING}`}>
            <table className="w-full min-w-[520px] border-collapse text-left text-xs">
              <thead className="bg-raised text-fg-2">
                <tr><th className="px-3 py-2 font-semibold">컷</th><th className="px-3 py-2 font-semibold">판정</th><th className="px-3 py-2 font-semibold">근거 및 시정 권고</th></tr>
              </thead>
              <tbody>
                {complianceReport.findings.map((finding) => (
                  <tr key={finding.findingId} className="border-t border-line">
                    <td className="px-3 py-2 font-semibold tabular-nums">{finding.cutNumber}번</td>
                    <td className="px-3 py-2"><span className={finding.severity === "block" ? "font-bold text-bad" : "font-semibold text-warn"}>{finding.severity === "block" ? "차단" : "주의"}</span></td>
                    <td className="px-3 py-2 text-fg">{finding.contextualReasonKo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-line bg-card p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold"><Fingerprint className="h-4 w-4 text-accent" aria-hidden="true" /><span>지각 그리드 지문 &amp; 크롭 유출 채증</span></h3>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setLeakScenario("full")} className={leakScenario === "full" ? BTN_SOLID : BTN_OUTLINE}>전체 재업로드</button>
              <button type="button" onClick={() => setLeakScenario("crop")} className={leakScenario === "crop" ? BTN_SOLID : BTN_OUTLINE}>4분면 크롭 유출</button>
              <button type="button" onClick={() => setLeakScenario("unrelated")} className={leakScenario === "unrelated" ? BTN_SOLID : BTN_OUTLINE}>무관 이미지</button>
            </div>
          </div>
          <p className="text-xs text-fg-2 tabular-nums">매칭 상태: <strong className="text-fg">{forensicsResult.matchMode}</strong> · 해밍 거리 <strong className="text-fg">{forensicsResult.bestHammingDistance}/64</strong> · 영역 {forensicsResult.matchedRegion}</p>
          {forensicsResult.evidenceReceipt && forensicsResult.licenseConversionNotice && (
            <div className="rounded-lg border border-good bg-good-soft p-3 text-xs text-fg">
              <div className="font-bold">채증 영수증 {forensicsResult.evidenceReceipt.receiptId} (유사도 <span className="tabular-nums">{forensicsResult.evidenceReceipt.similarityPct}%</span>)</div>
              <p className="mt-1 text-fg-2">{forensicsResult.licenseConversionNotice.summaryKo}</p>
            </div>
          )}
        </div>
      </div>

      {/* 탭 4: 굿즈 칼선 · 연출/모션 · 외주 견적 · 한손 매크로 */}
      <div id={`${uid}-panel-merch-presets`} role="tabpanel" aria-labelledby={`${uid}-tab-merch-presets`} tabIndex={0} hidden={activeTab !== "merch-presets"} className="mt-4 space-y-4">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-line bg-card p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-sm font-bold"><Scissors className="h-4 w-4 text-accent" aria-hidden="true" /><span>굿즈 인쇄 칼선·도련 1클릭 컴파일러</span></h3>
              <span className="text-xs font-semibold text-fg-2 tabular-nums">칼선 +{merchResult.cutOffsetMm}mm · 도련 +{merchResult.bleedMm}mm · {merchDpi} DPI</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {(["diecut-sticker", "acrylic-keyring", "art-postcard"] as const).map((kind) => (
                <button key={kind} type="button" onClick={() => setMerchKind(kind)} className={merchKind === kind ? BTN_SOLID : BTN_OUTLINE}>{MERCH_PRODUCT_SPECS[kind].labelKo}</button>
              ))}
              <button type="button" onClick={() => setMerchDpi((d) => (d === 300 ? 150 : 300))} className={BTN_OUTLINE}>DPI 전환 ({merchDpi})</button>
            </div>
            <ul className="space-y-1 text-xs">
              {merchResult.preflightChecks.map((chk) => (
                <li key={chk.checkId} className="flex items-center justify-between rounded-md border border-line bg-canvas px-2.5 py-1.5">
                  <span>{chk.labelKo}</span>
                  <span className={chk.passed ? "font-semibold text-good" : "font-bold text-bad"}>{chk.passed ? "통과" : "보완 필요"}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-3 rounded-xl border border-line bg-card p-3.5">
            <h3 className="flex items-center gap-1.5 text-sm font-bold"><Camera className="h-4 w-4 text-accent" aria-hidden="true" /><span>제로-프롬프트 연출 &amp; 표현어 모션 프리셋</span></h3>
            <div className="flex flex-wrap gap-1.5">
              {CINEMATOGRAPHY_PRESETS.slice(0, 3).map((preset) => (
                <button key={preset.presetId} type="button" onClick={() => setSelectedCinemaId(preset.presetId)} className={selectedCinemaId === preset.presetId ? BTN_SOLID : BTN_OUTLINE}>{preset.labelKo}</button>
              ))}
            </div>
            <p className="rounded-lg border border-line bg-canvas p-2.5 text-xs text-fg">{cinemaRecipe.summaryKo}</p>
            <div className="flex flex-wrap gap-1.5">
              {EXPRESSIVE_MOTION_PRESETS.slice(0, 3).map((motion) => (
                <button key={motion.motionId} type="button" onClick={() => setSelectedMotionId(motion.motionId)} className={selectedMotionId === motion.motionId ? BTN_ACTIVE : BTN_OUTLINE}>{motion.phraseKo}</button>
              ))}
            </div>
            <p className="text-xs text-fg-2 tabular-nums">커브 cubic-bezier({activeMotionPreset.cubicBezier.join(", ")}) · {activeMotionPreset.durationMs}ms — {activeMotionPreset.directionTipKo}</p>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-line bg-card p-3.5">
            <h3 className="flex items-center gap-1.5 text-sm font-bold"><Calculator className="h-4 w-4 text-accent" aria-hidden="true" /><span>정수 KRW 외주 자동 견적 계산기</span></h3>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <label htmlFor={quoteCutInputId} className="space-y-1">
                <span className="block text-fg-2">컷 수</span>
                <input id={quoteCutInputId} aria-describedby={quoteCutHintId} type="number" min={1} max={500} value={quoteCutCount} onChange={(e) => setQuoteCutCount(Number(e.target.value))} className={`min-h-11 w-full rounded-lg border border-line bg-canvas px-2 tabular-nums ${FOCUS_RING}`} />
                <span id={quoteCutHintId} className="block text-[11px] text-fg-3">1~500컷 정수</span>
              </label>
              <label htmlFor={quoteDaysInputId} className="space-y-1">
                <span className="block text-fg-2">마감(일)</span>
                <input id={quoteDaysInputId} aria-describedby={quoteDaysHintId} type="number" min={1} max={90} value={quoteDays} onChange={(e) => setQuoteDays(Number(e.target.value))} className={`min-h-11 w-full rounded-lg border border-line bg-canvas px-2 tabular-nums ${FOCUS_RING}`} />
                <span id={quoteDaysHintId} className="block text-[11px] text-fg-3">1~90일(6일 이하 급행)</span>
              </label>
              <label htmlFor={quoteRevInputId} className="space-y-1">
                <span className="block text-fg-2">수정(회)</span>
                <input id={quoteRevInputId} aria-describedby={quoteRevHintId} type="number" min={0} max={20} value={quoteRevisions} onChange={(e) => setQuoteRevisions(Number(e.target.value))} className={`min-h-11 w-full rounded-lg border border-line bg-canvas px-2 tabular-nums ${FOCUS_RING}`} />
                <span id={quoteRevHintId} className="block text-[11px] text-fg-3">0~20회(2회 기본 포함)</span>
              </label>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(["lineart", "flat-color", "full-finishing"] as const).map((stage) => (
                <button key={stage} type="button" onClick={() => setQuoteStage(stage)} className={quoteStage === stage ? BTN_ACTIVE : BTN_OUTLINE}>{stage === "lineart" ? "선화" : stage === "flat-color" ? "밑색" : "완성 마감"}</button>
              ))}
            </div>
            <p className={`rounded-lg border p-2.5 text-xs font-bold tabular-nums [word-break:keep-all] ${outsourceQuote.ok ? "border-line bg-canvas text-fg" : "border-bad bg-bad-soft text-bad"}`}>
              {outsourceQuote.ok ? `총 견적(VAT 포함): ${outsourceQuote.totalIncVatKrw.toLocaleString("ko-KR")}원 (수수료 ${outsourceQuote.platformFeeKrw.toLocaleString("ko-KR")}원)` : outsourceQuote.messageKo}
            </p>
          </div>

          <div className="space-y-3 rounded-xl border border-line bg-card p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-sm font-bold"><Keyboard className="h-4 w-4 text-accent" aria-hidden="true" /><span>한손 한글 대사·효과음 매크로 키맵</span></h3>
              <div className="flex gap-1.5">
                <button type="button" onClick={() => setMacroBank("dialogue-balloon")} className={macroBank === "dialogue-balloon" ? BTN_SOLID : BTN_OUTLINE}>대사·말풍선</button>
                <button type="button" onClick={() => setMacroBank("sfx-onomatopoeia")} className={macroBank === "sfx-onomatopoeia" ? BTN_SOLID : BTN_OUTLINE}>한글 효과음</button>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {ONE_HAND_KOREAN_MACRO_PROFILES[macroBank].slice(0, 8).map((binding) => (
                <button key={binding.keyCode} type="button" onClick={() => { setLastMacroOutput(`[${binding.keyCap}] ${binding.labelKo} → "${binding.insertText}"`); setLiveBanner({ tone: "info", textKo: `한손 매크로 ${binding.labelKo} 입력을 실행했습니다.` }); }} className={BTN_OUTLINE}>
                  <span className="font-bold text-accent">{binding.keyCap}</span><span>{binding.labelKo}</span>
                </button>
              ))}
            </div>
            <p className="rounded-lg border border-line bg-canvas p-2 text-xs text-fg-2 [word-break:keep-all]">{lastMacroOutput}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
