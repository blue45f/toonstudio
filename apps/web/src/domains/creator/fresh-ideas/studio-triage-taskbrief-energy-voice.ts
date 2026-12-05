/**
 * studio-triage-taskbrief-energy-voice.ts — Cross-surface v2.0 `focus-my-energy` + `prep-for-meetings`
 * + `get-more-perspectives` + `match-my-writing-style` engine for:
 * 1) ProductionMyReviewTriageSection (My Review Priority Board -> Energy DO NOW + 30s Sync Brief)
 * 2) ProductionTaskBriefEditor (Assistant/Artist Task Brief -> 10m Micro-Starter + 5-Advisor Clarity Audit + Voice Polish)
 */

import type { ProductionTaskBriefBlock } from "@toonstudio/core/production";

import type { MyReviewTriageItem } from "../production-hub/production-my-review-triage-model";
import { deidentifyInternalDraftText } from "./fresh-ideas-quality-ecosystem";
import {
  calibratePersonalVoiceDraft,
  type AdvisorySpecialistSwapId,
  type AdvisoryStanceId,
  type CognitiveDemandTier,
  type EnergyBandwidthState,
  type VoicePresetId,
} from "./fresh-ideas-skill-chaining-engine";
import type { PaceToFreshIdeasHandoffPacket } from "./fresh-ideas-spark-pace-bridge";
import type { SurfaceAdvisorVerdict, SurfaceVoiceCardSummary } from "./studio-pace-review-perspectives-voice";
import type { SurfaceGlanceCard } from "./studio-surface-meeting-brief-bridge";

export interface MyReviewTriagedEntry {
  readonly item: MyReviewTriageItem;
  readonly tier: CognitiveDemandTier;
  readonly estimatedMinutes: number;
  readonly urgent: boolean;
  readonly rationale: string;
  readonly microStarterStep: string;
}

export interface MyReviewEnergyAndBriefReport {
  readonly lang: "ko" | "en";
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly walkIn15m: boolean;
  readonly totalFilteredCount: number;
  readonly overdueCount: number;
  readonly urgent24hCount: number;
  readonly changesRequestedCount: number;
  readonly doNowEntry: MyReviewTriagedEntry | null;
  readonly doNextEntries: readonly MyReviewTriagedEntry[];
  readonly deferredEntries: readonly MyReviewTriagedEntry[];
  readonly energyCoachingLine: string;
  readonly headerLine: string;
  readonly glanceCard: SurfaceGlanceCard;
  readonly mustDoItems: readonly string[];
  readonly mustKnowItems: readonly string[];
  readonly watchOutItems: readonly string[];
  readonly openingMove: string;
  readonly clipboardText: string;
  readonly freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket;
}

export interface TaskBriefEnergyAndVoiceReport {
  readonly lang: "ko" | "en";
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly totalBlockCount: number;
  readonly checklistCount: number;
  readonly uncheckedCount: number;
  readonly ambiguousTermCount: number;
  readonly detectedAmbiguousTerms: readonly string[];
  readonly doNowSummary: string;
  readonly microStarterChecklistText: string;
  readonly voteSummary: string;
  readonly forCount: number;
  readonly conditionalCount: number;
  readonly againstCount: number;
  readonly consensusVerdict: string;
  readonly decisionFlipThreshold: string;
  readonly advisors: readonly SurfaceAdvisorVerdict[];
  readonly voiceCard: SurfaceVoiceCardSummary;
  readonly calibratedBlocks: readonly ProductionTaskBriefBlock[];
  readonly calibratedClipboardText: string;
}

const KO_VAGUE_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string, string]> = [
  [/적당히/gu, "적당히", "지정 레퍼런스 기준에 맞춰"],
  [/느낌\s*있게/gu, "느낌 있게", "핵심 감정선과 명암 대비가 드러나게"],
  [/알아서/gu, "알아서", "체크 항목 우선순위 순서대로"],
  [/예쁘게/gu, "예쁘게", "캐릭터 시트 비율과 선 두께를 유지해"],
];

const EN_VAGUE_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string, string]> = [
  [/\bmake it pop\b/gi, "make it pop", "increase focal contrast per reference"],
  [/\bsomehow\b/gi, "somehow", "following the pinned layout guide"],
  [/\bas needed\b/gi, "as needed", "within the listed cut checkpoints"],
];

function maskText(text: string, lang: "ko" | "en", enabled: boolean): string {
  if (!enabled) return text;
  if (lang === "ko") return deidentifyInternalDraftText(text);
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[redacted-email]")
    .replace(/\b01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, "[redacted-phone]")
    .replace(/\b(?:PRJ|SEC|CONF|INT)-[A-Z0-9-]+\b/gi, "[redacted-id]");
}

function scoreEntry(
  tier: CognitiveDemandTier,
  urgent: boolean,
  energyState: EnergyBandwidthState,
  hardDeadlineToday: boolean,
  dueDeltaHours: number | null,
): number {
  let score = 0;
  if (hardDeadlineToday && urgent) score += 220;
  if (energyState === "sharp") {
    score += tier === "deep-work" ? 95 : tier === "steady-work" ? 60 : 25;
  } else if (energyState === "steady") {
    score += tier === "steady-work" ? 90 : tier === "deep-work" ? 65 : 40;
  } else {
    score += tier === "low-drain" ? 100 : tier === "steady-work" ? 50 : 10;
  }
  if (urgent) score += 30;
  if (dueDeltaHours !== null && dueDeltaHours < 0) score += 25;
  return score;
}

export function buildMyReviewTriageEnergyAndBrief(params: {
  readonly items: readonly MyReviewTriageItem[];
  readonly allCount: number;
  readonly myCount: number;
  readonly lang: "ko" | "en";
  readonly energyState?: EnergyBandwidthState;
  readonly hardDeadlineToday?: boolean;
  readonly walkIn15m?: boolean;
  readonly customCommitment?: string;
  readonly privacyMaskEnabled?: boolean;
}): MyReviewEnergyAndBriefReport {
  const {
    items,
    allCount,
    myCount,
    lang,
    energyState = "steady",
    hardDeadlineToday = false,
    walkIn15m = false,
    customCommitment = "",
    privacyMaskEnabled = false,
  } = params;
  const en = lang === "en";
  const mask = (v: string) => maskText(v, lang, privacyMaskEnabled);

  const overdueCount = items.filter(
    (item) => item.dueDeltaHours !== null && item.dueDeltaHours < 0,
  ).length;
  const urgent24hCount = items.filter(
    (item) => item.dueDeltaHours !== null && item.dueDeltaHours >= 0 && item.dueDeltaHours <= 24,
  ).length;
  const changesRequestedCount = items.filter(
    (item) => item.status === "changes-requested",
  ).length;

  const entries: MyReviewTriagedEntry[] = items.map((item) => {
    const isOverdue = item.dueDeltaHours !== null && item.dueDeltaHours < 0;
    const isDueSoon = item.dueDeltaHours !== null && item.dueDeltaHours <= 24;
    const isUrgent = isOverdue || isDueSoon || item.status === "changes-requested";
    const tier: CognitiveDemandTier =
      item.status === "changes-requested" || isOverdue
        ? "deep-work"
        : item.status === "resubmitted"
          ? "steady-work"
          : "low-drain";
    const baseMins = tier === "deep-work" ? 20 : tier === "steady-work" ? 12 : 6;
    const force10m = hardDeadlineToday && isUrgent;
    const safeCut = mask(item.cutId);
    const safeTitle = mask(item.title);

    return {
      item,
      tier,
      estimatedMinutes: force10m ? 10 : baseMins,
      urgent: isUrgent,
      rationale: isOverdue
        ? en
          ? "Overdue review blocker"
          : "기한 초과 최우선 검수"
        : item.status === "changes-requested"
          ? en
            ? "Changes-requested root fix"
            : "수정요청 핵심 재검토"
          : item.status === "resubmitted"
            ? en
              ? "Re-submitted diff check"
              : "재제출 수정 반영 대조"
            : en
              ? "Quick final sign-off"
              : "빠른 최종 승인 확인",
      microStarterStep: force10m
        ? en
          ? `10m starter: Open ${safeCut} (${safeTitle}) and confirm only the primary revision crop before full sign-off.`
          : `10분 첫 단계: ${safeCut}(${safeTitle})을 열어 핵심 수정 1곳 반영 여부만 먼저 판정하세요.`
        : en
          ? `Open ${safeCut} and complete ${item.status} decision for ${mask(item.primaryAssigneeLabel)}.`
          : `${safeCut} 대상 컷으로 이동해 ${mask(item.primaryAssigneeLabel)} 담당 항목을 판정하세요.`,
    };
  });

  const sorted = [...entries].sort(
    (a, b) =>
      scoreEntry(b.tier, b.urgent, energyState, hardDeadlineToday, b.item.dueDeltaHours) -
      scoreEntry(a.tier, a.urgent, energyState, hardDeadlineToday, a.item.dueDeltaHours),
  );

  const deferredEntries =
    energyState === "fried" && !hardDeadlineToday
      ? sorted.filter((e) => e.tier === "deep-work")
      : [];
  const eligible =
    energyState === "fried" && !hardDeadlineToday
      ? sorted.filter((e) => e.tier !== "deep-work")
      : sorted;

  const doNowEntry = eligible[0] ?? sorted[0] ?? null;
  const doNextEntries = Object.freeze(
    eligible.filter((e) => e.item.id !== doNowEntry?.item.id).slice(0, 2),
  );

  const energyCoachingLine =
    energyState === "fried" && hardDeadlineToday
      ? en
        ? "Fried + Deadline Today: Slicing top overdue/changes-requested review into a 10-minute single-cut decision."
        : "방전 직전 + 오늘 마감: 기한 임박·수정요청 1건을 10분 핵심 영역 판정 단계로 쪼개 바로 처리합니다."
      : energyState === "fried"
        ? en
          ? "Low bandwidth: Clearing fast awaiting-approval sign-offs first and holding heavy rework threads."
          : "저에너지 보호 모드: 무거운 수정요청 논쟁은 잠시 보류하고 빠른 승인 대기 컷부터 정리합니다."
        : energyState === "sharp"
          ? en
            ? "Peak focus window: Tackling overdue and changes-requested cuts first while visual judgment is sharp."
            : "고집중 골든타임: 판단력이 가장 또렷할 때 기한 초과 및 수정요청 컷부터 먼저 돌파합니다."
          : en
            ? "Steady cadence: Reviewing resubmitted cuts in balanced 12-minute blocks."
            : "안정 리듬 모드: 재검수 제출본을 12분 호흡으로 막힘없이 대조·승인합니다.";

  const cap = walkIn15m ? 2 : 4;
  const trimmedCommit = mask(customCommitment.trim());
  const mustDoRaw: string[] = [];
  if (trimmedCommit) {
    mustDoRaw.push(en ? `[Commitment] ${trimmedCommit}` : `[사전 약속] ${trimmedCommit}`);
  }
  if (doNowEntry) {
    mustDoRaw.push(
      `${mask(doNowEntry.item.cutId)} ${mask(doNowEntry.item.title)} — ${doNowEntry.microStarterStep}`,
    );
  }
  for (const next of doNextEntries) {
    mustDoRaw.push(`${mask(next.item.cutId)} (${next.rationale})`);
  }
  if (mustDoRaw.length === 0) {
    mustDoRaw.push(
      en
        ? "No pending review items in the active filter — queue is clear."
        : "현재 필터 조건에 남은 검수 대기 항목이 없습니다.",
    );
  }

  const mustKnowItems = Object.freeze([
    en
      ? `Queue scope: ${items.length} filtered of ${allCount} total (${myCount} assigned to me).`
      : `큐 현황: 전체 ${allCount}건 중 현재 필터 ${items.length}건 (내 담당 ${myCount}건).`,
  ]);

  const watchOutRaw: string[] = [];
  if (overdueCount > 0) {
    watchOutRaw.push(
      en
        ? `${overdueCount} review item(s) are past due — unblock downstream stage handoffs first.`
        : `기한이 지난 검수 ${overdueCount}건 존재 — 후속 공정 대기를 막기 위해 최우선 판정이 필요합니다.`,
    );
  }
  if (urgent24hCount > 0 || changesRequestedCount > 0) {
    watchOutRaw.push(
      en
        ? `${urgent24hCount} due within 24h · ${changesRequestedCount} changes-requested item(s) open.`
        : `24시간 내 마감 ${urgent24hCount}건 · 수정요청 미해결 ${changesRequestedCount}건 열림.`,
    );
  }
  if (watchOutRaw.length === 0) {
    watchOutRaw.push(
      en
        ? "Zero overdue or <24h urgent bottlenecks in this review view."
        : "기한 초과나 24시간 내 임박한 검수 병목이 없습니다.",
    );
  }

  const mustDoItems = Object.freeze(mustDoRaw.slice(0, cap));
  const watchOutItems = Object.freeze(watchOutRaw.slice(0, cap));

  const glanceCard: SurfaceGlanceCard = Object.freeze({
    contextAndGoal: en
      ? `My Review Triage (${items.length} active · ${overdueCount} overdue)`
      : `내 검수 우선순위 큐 (활성 ${items.length}건 · 지연 ${overdueCount}건)`,
    yourCoreMove: doNowEntry
      ? `${mask(doNowEntry.item.cutId)} (${doNowEntry.rationale})`
      : en
        ? "Confirm clean review queue"
        : "검수 큐 완료 확정",
    topRisk: watchOutItems[0] ?? "",
  });

  const openingMove = doNowEntry
    ? en
      ? `"Starting review sync with ${mask(doNowEntry.item.cutId)} (${doNowEntry.rationale}); ${items.length} total items queued."`
      : `"검수 동기화 시작합니다. 활성 ${items.length}건 중 ${mask(doNowEntry.item.cutId)}(${doNowEntry.rationale})부터 먼저 확정하겠습니다."`
    : en
      ? `"All filtered review items are cleared; ready for next submission batch."`
      : `"현재 필터 기준 검수 대기 항목이 모두 정리되어 다음 제출본을 받을 수 있습니다."`;

  const headerLine = en
    ? `[30s My Review Brief${walkIn15m ? " · <15m Walk-In" : ""}] Active ${items.length} · Overdue ${overdueCount}`
    : `[30초 내 검수 브리프${walkIn15m ? " · <15분 압축" : ""}] 활성 ${items.length}건 · 기한지남 ${overdueCount}건`;

  const clipboardText = [
    headerLine,
    `- ${glanceCard.contextAndGoal} | ${glanceCard.yourCoreMove}`,
    `[01 Must Do] ${mustDoItems.join(" / ")}`,
    `[02 Must Know] ${mustKnowItems.join(" / ")}`,
    `[03 Watch Out] ${watchOutItems.join(" / ")}`,
    `[04 Opening Move] ${openingMove}`,
  ].join("\n");

  const epLabel = mask(doNowEntry?.item.episodeLabel ?? "EP.01");
  const clearedRatio = allCount > 0 ? Math.max(0, Math.round(((allCount - items.length) / allCount) * 100)) : 100;

  const freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket = Object.freeze({
    handoffId: `my-review-triage-${items.length}-${overdueCount}-${energyState}`,
    presetId: "weekly-60",
    episodeLabel: epLabel,
    targetCuts: Math.max(8, allCount * 4),
    daysRemaining: overdueCount > 0 || hardDeadlineToday ? 1 : 3,
    dailyRequiredUnits: Math.max(1, items.length),
    overallPct: clearedRatio,
    paceStatus: overdueCount > 0 || hardDeadlineToday ? "tight" : "steady",
    bottleneckStageId: "lettering",
    bottleneckStageLabelKo: "내 검수 큐",
    bottleneckStageLabelEn: "Review Triage",
    bottleneckPct: clearedRatio,
    recommendedCoreLensId: overdueCount > 0 ? "practical-playbook" : "what-they-missed",
    recommendedLensIndex: overdueCount > 0 ? 3 : 4,
    recommendedCutCount: 3,
    prescriptionKo: `검수 큐 활성 ${items.length}건(지연 ${overdueCount}건)을 3컷 재검수 단축 플레이북 시드로 전환합니다.`,
    prescriptionEn: `Convert ${items.length} active review item(s) (${overdueCount} overdue) into a 3-cut review turnaround seed.`,
    sourceTitleKo: en ? `My Review Triage Brief (${epLabel})` : `내 검수 30초 브리프 (${epLabel})`,
    sourceContentKo: clipboardText,
    createdAtIso: new Date().toISOString(),
  });

  return Object.freeze({
    lang,
    energyState,
    hardDeadlineToday,
    walkIn15m,
    totalFilteredCount: items.length,
    overdueCount,
    urgent24hCount,
    changesRequestedCount,
    doNowEntry,
    doNextEntries,
    deferredEntries: Object.freeze(deferredEntries),
    energyCoachingLine,
    headerLine,
    glanceCard,
    mustDoItems,
    mustKnowItems,
    watchOutItems,
    openingMove,
    clipboardText,
    freshIdeasPaceSeed,
  });
}

function stanceText(stance: AdvisoryStanceId, en: boolean): string {
  if (stance === "for") return en ? "For" : "찬성";
  if (stance === "against") return en ? "Against" : "반대";
  return en ? "Conditional" : "조건부 찬성";
}

function cleanAndReplaceVagueText(
  raw: string,
  lang: "ko" | "en",
  privacyMaskEnabled: boolean,
): { readonly cleaned: string; readonly matchedTerms: readonly string[] } {
  const table = lang === "ko" ? KO_VAGUE_REPLACEMENTS : EN_VAGUE_REPLACEMENTS;
  let next = raw;
  const matched: string[] = [];
  for (const [pattern, label, replacement] of table) {
    if (pattern.test(next)) {
      matched.push(label);
      next = next.replace(pattern, replacement);
    }
  }
  return {
    cleaned: maskText(next, lang, privacyMaskEnabled),
    matchedTerms: matched,
  };
}

export function evaluateTaskBriefEnergyAndVoice(params: {
  readonly blocks: readonly ProductionTaskBriefBlock[];
  readonly lang: "ko" | "en";
  readonly energyState?: EnergyBandwidthState;
  readonly hardDeadlineToday?: boolean;
  readonly specialistSwap?: AdvisorySpecialistSwapId;
  readonly voicePresetId?: VoicePresetId;
  readonly customVoiceSample?: string;
  readonly privacyMaskEnabled?: boolean;
}): TaskBriefEnergyAndVoiceReport {
  const {
    blocks,
    lang,
    energyState = "steady",
    hardDeadlineToday = false,
    specialistSwap = "editorial-pd",
    voicePresetId = "concise-lead",
    customVoiceSample = "",
    privacyMaskEnabled = false,
  } = params;
  const en = lang === "en";

  const checklistBlocks = blocks.filter((b) => b.kind === "checklist");
  const uncheckedBlocks = checklistBlocks.filter((b) => !b.checked);
  const headingBlock = blocks.find((b) => b.kind === "heading" && b.text.trim().length > 0);
  const firstProseBlock = blocks.find(
    (b) => (b.kind === "paragraph" || b.kind === "quote") && b.text.trim().length > 0,
  );

  const detectedSet = new Set<string>();
  for (const block of blocks) {
    const { matchedTerms } = cleanAndReplaceVagueText(block.text, lang, false);
    for (const term of matchedTerms) detectedSet.add(term);
  }
  const detectedAmbiguousTerms = Object.freeze([...detectedSet]);
  const ambiguousTermCount = detectedAmbiguousTerms.length;

  const focusTarget =
    uncheckedBlocks[0]?.text.trim() ||
    firstProseBlock?.text.trim().slice(0, 48) ||
    headingBlock?.text.trim() ||
    (en ? "Primary cut layer setup" : "핵심 컷 레이어 초기 세팅");
  const safeFocus = maskText(focusTarget, lang, privacyMaskEnabled);

  const microStarterChecklistText =
    energyState === "fried" || hardDeadlineToday
      ? en
        ? `[10m Starter] Open "${safeFocus}" and lock base line/layer grouping only`
        : `[10분 첫 단계] "${safeFocus}" 레이어 분리·기본 기준선 1곳만 먼저 확정`
      : en
        ? `[First Step] Verify reference sheet and complete "${safeFocus}"`
        : `[첫 단계] 기준 레퍼런스 시트 대조 후 "${safeFocus}" 우선 착수`;

  const doNowSummary =
    energyState === "fried" && hardDeadlineToday
      ? en
        ? `Fried + Deadline: Skip perfectionism and run the 10m starter ("${safeFocus}") first.`
        : `방전 직전 + 오늘 마감: 전체 완성 부담을 내려놓고 10분 첫 단계("${safeFocus}")만 바로 실행하세요.`
      : energyState === "fried"
        ? en
          ? `Low bandwidth: Start with 1 small checklist item ("${safeFocus}") before heavy rendering.`
          : `저에너지 모드: 고밀도 묘사 대신 가벼운 체크 항목("${safeFocus}") 1건부터 시작해 탄력을 붙이세요.`
        : energyState === "sharp"
          ? en
            ? `Peak focus: Tackle core composition & lighting instructions ("${safeFocus}") directly.`
            : `고집중 골든타임: 핵심 구도·조명 지시("${safeFocus}")부터 바로 돌파하세요.`
          : en
            ? `Steady cadence: Follow ${uncheckedBlocks.length || 1} checklist step(s) in order.`
            : `안정 리듬: 미완료 체크 항목 ${uncheckedBlocks.length || 1}건을 순서대로 소화하세요.`;

  const hasChecklist = checklistBlocks.length > 0;
  const isEmpty = blocks.every((b) => !b.text.trim());

  const opStance: AdvisoryStanceId = hasChecklist && !isEmpty ? "for" : "conditional";
  const skStance: AdvisoryStanceId = ambiguousTermCount > 0 || isEmpty ? "against" : "for";
  const cuStance: AdvisoryStanceId = uncheckedBlocks.length <= 5 && !isEmpty ? "for" : "conditional";
  const fiStance: AdvisoryStanceId = ambiguousTermCount > 0 ? "conditional" : "for";

  const specialistAdvisor: SurfaceAdvisorVerdict =
    specialistSwap === "legal-ip"
      ? {
          slotIndex: "03",
          roleId: "legal-ip",
          roleLabel: en ? "Asset & IP Guard" : "에셋·저작권 자문",
          stance: "conditional",
          stanceLabel: stanceText("conditional", en),
          rationale: en
            ? "State approved 3D/brush license scope explicitly so external assistants avoid unverified stock."
            : "외주·어시스턴트가 미검증 외부 소스를 쓰지 않도록 허용된 브러시·3D 에셋 범위를 명시하세요.",
        }
      : specialistSwap === "security"
        ? {
            slotIndex: "03",
            roleId: "security",
            roleLabel: en ? "Spoiler & Leak Guard" : "보안·유출 자문",
            stance: privacyMaskEnabled ? "for" : "conditional",
            stanceLabel: stanceText(privacyMaskEnabled ? "for" : "conditional", en),
            rationale: en
              ? "Mask unreleased finale spoilers and internal IDs before dispatching task briefs externally."
              : "외부 전달 지시서에는 미공개 결말 스포일러와 내부 관리 코드를 마스킹해 전달하세요.",
          }
        : {
            slotIndex: "03",
            roleId: "editorial-pd",
            roleLabel: en ? "Editorial PD" : "연재 PD 자문",
            stance: ambiguousTermCount === 0 && !isEmpty ? "for" : "conditional",
            stanceLabel: stanceText(ambiguousTermCount === 0 && !isEmpty ? "for" : "conditional", en),
            rationale:
              ambiguousTermCount > 0
                ? en
                  ? `Replace ${ambiguousTermCount} vague phrase(s) (${detectedAmbiguousTerms.join(", ")}) with concrete reference criteria.`
                  : `모호한 표현 ${ambiguousTermCount}건(${detectedAmbiguousTerms.join(", ")})을 구체적인 레퍼런스 기준으로 치환해 재작업을 막으세요.`
                : en
                  ? "Brief scope is concrete; pair with 1 checklist item per deliverable layer."
                  : "지시 범위가 명확합니다. 납품 레이어별 체크 항목만 유지하면 재작업 없이 통과됩니다.",
          };

  const advisors: readonly SurfaceAdvisorVerdict[] = Object.freeze([
    {
      slotIndex: "01",
      roleId: "operator",
      roleLabel: en ? "Production Ops" : "공정 운영 총괄",
      stance: opStance,
      stanceLabel: stanceText(opStance, en),
      rationale: hasChecklist
        ? en
          ? `${checklistBlocks.length} checklist item(s) anchor handoff verification.`
          : `체크 항목 ${checklistBlocks.length}개가 포함되어 납품 누락 점검이 가능합니다.`
        : en
          ? "Add at least 1 checklist block so layer/resolution handoff is verifiable."
          : "납품 레이어·해상도 누락을 막으려면 최소 1개 이상의 체크 항목 블록을 추가하세요.",
    },
    {
      slotIndex: "02",
      roleId: "skeptic",
      roleLabel: en ? "Ambiguity Auditor" : "모호성·재작업 감사",
      stance: skStance,
      stanceLabel: stanceText(skStance, en),
      rationale:
        ambiguousTermCount > 0
          ? en
            ? `Detected vague wording (${detectedAmbiguousTerms.join(", ")}) that causes 2nd-round redraws.`
            : `"${detectedAmbiguousTerms.join('", "')}" 같은 모호어는 해석 차이로 인한 재작업을 유발합니다.`
          : isEmpty
            ? en
              ? "Empty task brief leaves scope undefined."
              : "비어 있는 작업 지시서는 착수 지연을 유발합니다."
            : en
              ? "Zero vague filler expressions detected."
              : "모호한 지시어 없이 실행 기준이 또렷합니다.",
    },
    specialistAdvisor,
    {
      slotIndex: "04",
      roleId: "customer",
      roleLabel: en ? "Assistant UX Lens" : "작업자 가독성 대변인",
      stance: cuStance,
      stanceLabel: stanceText(cuStance, en),
      rationale: en
        ? "Short voice-calibrated paragraphs + 10m starter step let artists start drawing immediately."
        : "내 말투로 정돈된 단문 지시와 10분 첫 단계가 있으면 작업자가 즉시 펜을 들 수 있습니다.",
    },
    {
      slotIndex: "05",
      roleId: "finance",
      roleLabel: en ? "Revision Cost Guard" : "수정 비용 방어 자문",
      stance: fiStance,
      stanceLabel: stanceText(fiStance, en),
      rationale: en
        ? "Eliminating subjective phrasing cuts assistant revision rounds before deadline."
        : "주관적 표현을 사전에 제거하면 마감 직전 수정 왕복 비용이 크게 줄어듭니다.",
    },
  ]);

  const forCount = advisors.filter((a) => a.stance === "for").length;
  const conditionalCount = advisors.filter((a) => a.stance === "conditional").length;
  const againstCount = advisors.filter((a) => a.stance === "against").length;
  const voteSummary = en
    ? `For ${forCount} · Conditional ${conditionalCount} · Against ${againstCount}`
    : `찬성 ${forCount} · 조건부 ${conditionalCount} · 반대 ${againstCount}`;

  const consensusVerdict =
    ambiguousTermCount > 0
      ? en
        ? `Polish ${ambiguousTermCount} vague expression(s) into reference-backed instructions before assigning.`
        : `배정 전 모호한 표현 ${ambiguousTermCount}건을 레퍼런스 기반 명확한 지시문으로 윤문하세요.`
      : isEmpty
        ? en
          ? "Generate a structured 3-block starter brief (Heading + Scope + 10m Checklist) to kick off."
          : "제목·핵심 범위·10분 첫 단계 체크리스트 3블록 기본 지시서를 생성해 바로 착수하세요."
        : en
          ? "Brief structure is solid — lock personal voice tone and attach the 10m starter step."
          : "지시서 구조가 안정적입니다. 내 말투 톤만 통일해 바로 전달하세요.";

  const decisionFlipThreshold = en
    ? "Flip rule: If >5 checklist items pile into one task or >1 vague adjective remains, split into 2 sequential stages."
    : "반전 임계치: 단일 지시서에 체크 항목이 6개를 넘거나 모호어가 남아 있으면 선화·후보정 2단계 작업으로 분리하세요.";

  const trimmedSample = customVoiceSample.trim();
  const baseHeadline =
    headingBlock?.text.trim() ||
    (en ? "Cut Production & Layer Handoff Brief" : "컷 작화 및 레이어 납품 작업 지시서");
  const baseBody =
    firstProseBlock?.text.trim() ||
    (en
      ? "Match character proportions and lighting direction to the episode reference sheet, keeping line and color layers separated."
      : "회차 기준 레퍼런스 시트의 캐릭터 비율과 주광원 방향을 맞추고, 선화와 밑색 레이어를 분리해 저장해 주세요.");

  let voiceCard: SurfaceVoiceCardSummary;
  const polishLine = (line: string): string => {
    const { cleaned } = cleanAndReplaceVagueText(line, lang, privacyMaskEnabled);
    if (lang === "ko") {
      const calibrated = calibratePersonalVoiceDraft({
        presetId: voicePresetId,
        customSampleKo: trimmedSample,
        baseHeadlineKo: baseHeadline,
        baseBodyKo: cleaned,
        privacyMaskEnabled,
      });
      return calibrated.rewrittenDraftKo.split("\n\n").slice(1).join("\n\n").trim() || calibrated.rewrittenDraftKo;
    }
    if (voicePresetId === "formal-partner") {
      return `Please execute per specification: ${cleaned}`;
    }
    if (voicePresetId === "warm-creator-note") {
      return `Studio note: ${cleaned} Let's check the preview together once base flats are in.`;
    }
    return cleaned;
  };

  if (lang === "ko") {
    const koMeta = calibratePersonalVoiceDraft({
      presetId: voicePresetId,
      customSampleKo: trimmedSample,
      baseHeadlineKo: baseHeadline,
      baseBodyKo: baseBody,
      privacyMaskEnabled,
    }).voiceCard;
    voiceCard = {
      presetId: koMeta.presetId,
      sourceLabel: koMeta.sourceLabelKo,
      registerLabel: koMeta.registerLabelKo,
      cadenceLabel: koMeta.cadenceLabelKo,
      openingHabit: koMeta.openingHabitKo,
      closingHabit: koMeta.closingHabitKo,
    };
  } else {
    const effPreset: VoicePresetId =
      trimmedSample.length >= 8 ? "custom-sample" : voicePresetId === "custom-sample" ? "concise-lead" : voicePresetId;
    voiceCard = {
      presetId: effPreset,
      sourceLabel: effPreset === "custom-sample" ? "Custom Sample Voice" : "Studio Brief Voice Preset",
      registerLabel: effPreset === "formal-partner" ? "Formal Specification" : effPreset === "warm-creator-note" ? "Warm Collaborative" : "Crisp Direct",
      cadenceLabel: "Concrete layer & reference instructions",
      openingHabit: "Scope-first lead",
      closingHabit: "Clear deliverable check",
    };
  }

  const calibratedBlocks: readonly ProductionTaskBriefBlock[] =
    blocks.length === 0
      ? Object.freeze([
          {
            id: "brief-starter-heading",
            kind: "heading",
            text: maskText(baseHeadline, lang, privacyMaskEnabled),
          },
          {
            id: "brief-starter-body",
            kind: "paragraph",
            text: polishLine(baseBody),
          },
          {
            id: "brief-starter-check",
            kind: "checklist",
            text: microStarterChecklistText,
            checked: false,
          },
        ])
      : Object.freeze(
          blocks.map((block) => {
            if (!block.text.trim()) return block;
            if (block.kind === "paragraph" || block.kind === "quote") {
              return { ...block, text: polishLine(block.text) };
            }
            const { cleaned } = cleanAndReplaceVagueText(block.text, lang, privacyMaskEnabled);
            return { ...block, text: cleaned };
          }),
        );

  const calibratedClipboardText = calibratedBlocks
    .map((b) =>
      b.kind === "heading"
        ? `# ${b.text}`
        : b.kind === "checklist"
          ? `- [${b.checked ? "x" : " "}] ${b.text}`
          : b.kind === "quote"
            ? `> ${b.text}`
            : b.text,
    )
    .join("\n");

  return Object.freeze({
    lang,
    energyState,
    hardDeadlineToday,
    totalBlockCount: blocks.length,
    checklistCount: checklistBlocks.length,
    uncheckedCount: uncheckedBlocks.length,
    ambiguousTermCount,
    detectedAmbiguousTerms,
    doNowSummary,
    microStarterChecklistText,
    voteSummary,
    forCount,
    conditionalCount,
    againstCount,
    consensusVerdict,
    decisionFlipThreshold,
    advisors,
    voiceCard,
    calibratedBlocks,
    calibratedClipboardText,
  });
}
