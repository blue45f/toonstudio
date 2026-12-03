/**
 * 글로벌·동남아 원격 웹툰 어시스턴트 브리지, 객관 신뢰도·보너스 티어 산식,
 * 공정 용어집 기반 다국어 작업 지시서 변환 및 SHA-256 검수·인계 영수증 엔진.
 *
 * - 중개 수수료 0% · 에스크로 예치/결제 대행 없이 당사자 간 직접 정산을 전제로 한다.
 * - 정적 시드·용어집 데이터는 `plaza-global-sourcing-catalog.ts`에 분리 보관한다.
 */

import type { PlazaTrustBadgeView } from "@/platform/studio-ecosystem-client";
import { sha256Hex } from "@/shared/lib/sha256-hex";

import {
  getDetailedWebtoonRole,
  type ExtendedWebtoonRoleCode,
  type PlazaAssistantAvatar,
  type PlazaPartySlot,
  type PlazaRecruitmentParty,
} from "./mmorpg-plaza-matching";
import {
  GLOBAL_DEFAULT_TRUST_BADGES,
  THREE_CUT_TRIAL_CHECKLIST,
  WEBTOON_GLOSSARY_TERMS,
  getPlazaAvatarGeoMeta,
  getPlazaLanguageOption,
  type PlazaLanguageCode,
  type WebtoonGlossaryTerm,
} from "./plaza-global-sourcing-catalog";

export {
  GLOBAL_DEFAULT_TRUST_BADGES,
  GLOBAL_PLAZA_GEO_META,
  GLOBAL_PLAZA_SAMPLE_AVATARS,
  PLAZA_FLOOR_ZONES,
  PLAZA_LANGUAGE_OPTIONS,
  THREE_CUT_TRIAL_CHECKLIST,
  WEBTOON_GLOSSARY_TERMS,
  getPlazaAvatarGeoMeta,
  getPlazaLanguageOption,
  type PlazaAvatarGeoMeta,
  type PlazaFloorZoneId,
  type PlazaFloorZoneSpec,
  type PlazaLanguageCode,
  type PlazaLanguageOption,
  type ThreeCutTrialCheckpoint,
  type WebtoonGlossaryTerm,
} from "./plaza-global-sourcing-catalog";

export interface MultiCurrencyRateDisplay {
  readonly krwLabel: string;
  readonly referenceLabel: string;
  readonly fullLabel: string;
  /** 다른 언어 지시서에 넣는 영어 표기(한글 없음). */
  readonly fullLabelEn: string;
}

/**
 * 컷당 원화 단가를 대상 언어권 참고 화폐(약 환산)와 함께 표시한다.
 * 실시간 결제 환율이 아닌 협의 참고 기준치임을 명시한다.
 */
export function formatMultiCurrencyCutRate(
  rateKrw: number,
  targetLang: PlazaLanguageCode,
): MultiCurrencyRateDisplay {
  const safeKrw = Math.max(0, Math.round(rateKrw));
  const krwLabel = `${safeKrw.toLocaleString("ko-KR")}원`;
  const lang = getPlazaLanguageOption(targetLang);
  if (lang.referenceCurrency === "KRW") {
    const usdApprox = (safeKrw * 0.00074).toFixed(1);
    const referenceLabel = `참고 약 ${usdApprox} USD`;
    const fullLabelEn = `KRW ${safeKrw.toLocaleString("en-US")} (approx. ${usdApprox} USD)`;
    return { krwLabel, referenceLabel, fullLabel: `${krwLabel} (${referenceLabel})`, fullLabelEn };
  }

  const converted = safeKrw * lang.approxPerKrw;
  const formattedLocal =
    lang.referenceCurrency === "USD"
      ? `${converted.toFixed(1)} USD`
      : lang.referenceCurrency === "VND" || lang.referenceCurrency === "IDR"
        ? `${(Math.round(converted / 1000) * 1000).toLocaleString("en-US")} ${lang.referenceCurrency}`
        : `${Math.round(converted).toLocaleString("en-US")} ${lang.referenceCurrency}`;
  const usdPart =
    lang.referenceCurrency === "USD" ? "" : ` · 약 ${(safeKrw * 0.00074).toFixed(1)} USD`;
  const referenceLabel = `참고 약 ${formattedLocal}${usdPart}`;
  const usdPartEn = lang.referenceCurrency === "USD" ? "" : ` · approx. ${(safeKrw * 0.00074).toFixed(1)} USD`;
  const fullLabelEn = `KRW ${safeKrw.toLocaleString("en-US")} (approx. ${formattedLocal}${usdPartEn})`;
  return { krwLabel, referenceLabel, fullLabel: `${krwLabel} (${referenceLabel})`, fullLabelEn };
}

export interface TimezoneOverlapResult {
  readonly baseUtcOffsetHours: number;
  readonly targetUtcOffsetHours: number;
  readonly diffHours: number;
  readonly absDiffHours: number;
  readonly overlapHours: number;
  readonly overlapWindowKstKo: string;
  readonly syncTier: "realtime" | "high-overlap" | "async-handoff";
  readonly summaryKo: string;
}

function formatHourKo(hour24: number): string {
  const norm = ((Math.round(hour24) % 24) + 24) % 24;
  return `${String(norm).padStart(2, "0")}:00`;
}

/**
 * 기준 시간대(기본 서울 KST UTC+9)와 원격 어시스턴트 시간대의 근무 겹침 시간을 계산한다.
 */
export function calculateTimezoneOverlap(
  targetUtcOffsetHours: number,
  baseUtcOffsetHours = 9,
  workStartHour = 10,
  workEndHour = 19,
): TimezoneOverlapResult {
  const diffHours = targetUtcOffsetHours - baseUtcOffsetHours;
  const absDiffHours = Math.abs(diffHours);
  const targetStartInBase = workStartHour - diffHours;
  const targetEndInBase = workEndHour - diffHours;

  let bestOverlap = 0;
  let bestStart = workStartHour;
  let bestEnd = workStartHour;

  for (const shift of [-24, 0, 24]) {
    const start = Math.max(workStartHour, targetStartInBase + shift);
    const end = Math.min(workEndHour, targetEndInBase + shift);
    if (end - start > bestOverlap) {
      bestOverlap = end - start;
      bestStart = start;
      bestEnd = end;
    }
  }

  const overlapHours = Math.max(0, Math.round(bestOverlap));
  const overlapWindowKstKo =
    overlapHours > 0
      ? `KST ${formatHourKo(bestStart)}~${formatHourKo(bestEnd)} (${overlapHours}시간)`
      : "동시 겹침 없음 (비동기 교대)";

  const syncTier: TimezoneOverlapResult["syncTier"] =
    absDiffHours <= 2 ? "realtime" : overlapHours >= 4 ? "high-overlap" : "async-handoff";

  const utcTag = `UTC${targetUtcOffsetHours >= 0 ? "+" : ""}${targetUtcOffsetHours}`;
  const summaryKo =
    absDiffHours === 0
      ? `서울(KST)과 동일 시간대(${utcTag}) · 일 ${overlapHours}시간 동시 협업 적합`
      : absDiffHours <= 2
        ? `서울(KST)과 ${absDiffHours}시간 시차(${utcTag}) · 일 ${overlapHours}시간 겹침 · 실시간 동시 협업 적합`
        : overlapHours >= 4
          ? `서울(KST)과 ${absDiffHours}시간 시차(${utcTag}) · 일 ${overlapHours}시간 부분 겹침`
          : `서울(KST)과 ${absDiffHours}시간 시차(${utcTag}) · 비동기 순차 인계 권장`;

  return {
    baseUtcOffsetHours,
    targetUtcOffsetHours,
    diffHours,
    absDiffHours,
    overlapHours,
    overlapWindowKstKo,
    syncTier,
    summaryKo,
  };
}

export interface WorkOrderTranslationInput {
  readonly termIds: readonly string[];
  readonly cutCount: number;
  readonly deadlineKstLabel: string;
  readonly ratePerCutKrw: number;
  readonly targetLang: PlazaLanguageCode;
  readonly targetUtcOffsetHours?: number;
  readonly customNoteKo?: string;
}

export interface WorkOrderTranslationResult {
  readonly targetLang: PlazaLanguageCode;
  readonly matchedTerms: readonly WebtoonGlossaryTerm[];
  readonly koBrief: string;
  readonly translatedBrief: string;
  readonly rateDisplay: MultiCurrencyRateDisplay;
  readonly timezoneOverlap: TimezoneOverlapResult;
}

/**
 * 웹툰 공정 용어집을 바탕으로 0-할루시네이션 한·다국어 병렬 작업 지시서를 생성한다.
 */
export function translateWebtoonWorkOrder(
  input: WorkOrderTranslationInput,
): WorkOrderTranslationResult {
  const safeCuts = Math.max(1, Math.min(200, Math.round(input.cutCount || 1)));
  const langOpt = getPlazaLanguageOption(input.targetLang);
  const utcOffset = input.targetUtcOffsetHours ?? langOpt.defaultUtcOffset;
  const overlap = calculateTimezoneOverlap(utcOffset);
  const rateDisplay = formatMultiCurrencyCutRate(input.ratePerCutKrw, input.targetLang);

  const selectedTerms = WEBTOON_GLOSSARY_TERMS.filter((term) => input.termIds.includes(term.id));
  const effectiveTerms =
    selectedTerms.length > 0 ? selectedTerms : [WEBTOON_GLOSSARY_TERMS[0], WEBTOON_GLOSSARY_TERMS[6]];
  const deadlineText = input.deadlineKstLabel.trim() || "오늘 23:00 KST";
  const note = input.customNoteKo?.trim() ?? "";

  const koTasks = effectiveTerms.map((t) => t.ko).join(" / ");
  const targetTasks = effectiveTerms.map((t) => t.translations[input.targetLang]).join(" / ");

  const koBrief = [
    `[작업 지시서] 공정: ${koTasks}`,
    `분량: ${safeCuts}컷 · 컷당 합의 단가: ${rateDisplay.krwLabel} (${rateDisplay.referenceLabel})`,
    `마감 기준: ${deadlineText} (${overlap.summaryKo})`,
    `원고 규격: 300dpi · sRGB · 중개 수수료 0%(당사자 직접 정산)`,
    ...(note ? [`추가 메모: ${note}`] : []),
  ].join("\n");

  const headerByLang: Readonly<Record<PlazaLanguageCode, string>> = {
    ko: "[작업 지시서]",
    en: "[Webtoon Work Order]",
    ja: "[ウェブトゥーン作業指示書]",
    id: "[Instruksi Kerja Webtoon]",
    vi: "[Phiếu Giao Việc Webtoon]",
    th: "[ใบสั่งงานเว็บตูน]",
    ph: "[Webtoon Work Order / Tagubilin]",
    es: "[Orden de Trabajo Webtoon]",
  };

  const translatedBrief = [
    `${headerByLang[input.targetLang]} Scope: ${targetTasks}`,
    `Volume: ${safeCuts} cuts · Rate: ${rateDisplay.fullLabelEn}`,
    `Deadline: ${deadlineText} (Local offset vs KST: ${overlap.diffHours >= 0 ? `+${overlap.diffHours}h` : `${overlap.diffHours}h`}, overlap ${overlap.overlapHours}h/day)`,
    `Spec: 300dpi · sRGB · 0% broker fee (direct peer settlement)`,
    ...(note ? [`Studio Note (KO original): ${note}`] : []),
  ].join("\n");

  return {
    targetLang: input.targetLang,
    matchedTerms: effectiveTerms,
    koBrief,
    translatedBrief,
    rateDisplay,
    timezoneOverlap: overlap,
  };
}

export interface PlazaChatGlossaryPreview {
  readonly targetLang: PlazaLanguageCode;
  readonly detectedCount: number;
  readonly detectedCuts: number | null;
  readonly translatedSummary: string;
  /** 찾아 바꾼 조각(컷 수 + 용어 번역). 화면이 제 언어로 머리를 붙일 때 쓴다. */
  readonly parts: readonly string[];
}

/**
 * 실시간 광장 채팅 문장에서 웹툰 공정 용어와 컷 수를 결정론적으로 검출해 다국어 미리보기를 만든다.
 */
export function translatePlazaChatSnippet(
  textKo: string,
  targetLang: PlazaLanguageCode,
): PlazaChatGlossaryPreview {
  const clean = textKo.trim();
  if (!clean) {
    return { targetLang, detectedCount: 0, detectedCuts: null, translatedSummary: "", parts: [] };
  }

  const cutMatch = /(\d{1,3})\s*컷/u.exec(clean);
  const detectedCuts = cutMatch ? Number(cutMatch[1]) : null;
  const matched = WEBTOON_GLOSSARY_TERMS.filter(
    (term) =>
      clean.includes(term.ko) ||
      term.aliasesKo.some((alias) => clean.toLowerCase().includes(alias.toLowerCase())),
  );

  const parts: string[] = [];
  if (detectedCuts !== null) parts.push(`${detectedCuts} cuts`);
  for (const term of matched) parts.push(term.translations[targetLang]);

  const langOpt = getPlazaLanguageOption(targetLang);
  const translatedSummary =
    parts.length > 0
      ? `[${langOpt.shortCode} 공정 변환] ${parts.join(" · ")}`
      : `[${langOpt.shortCode} 원문 참고] 공정 키워드 입력 시 자동 변환 (예: 밑색 분리, 펜선 정리, 12컷)`;

  return { targetLang, detectedCount: matched.length, detectedCuts, translatedSummary, parts };
}

export type ObjectiveTrustTierId =
  | "anchor-master"
  | "verified-pro"
  | "rising-verified"
  | "trial-onboarding";

export interface ObjectiveTrustScoreInput {
  readonly onTimeDeliveryRatePct: number;
  readonly cleanPassRatePct: number;
  readonly verifiedHandoffCount: number;
  readonly medianResponseMinutes: number;
  readonly threeCutTrialPassed: boolean;
}

export interface ObjectiveTrustScoreBreakdown {
  readonly onTimePoints: number;
  readonly cleanPassPoints: number;
  readonly handoffPoints: number;
  readonly responsePoints: number;
  readonly trialPoints: number;
}

export interface ObjectiveTrustBonusEvaluation {
  readonly trustScore: number;
  readonly breakdown: ObjectiveTrustScoreBreakdown;
  readonly tierId: ObjectiveTrustTierId;
  readonly tierLabelKo: string;
  readonly recommendedDirectBonusPct: 0 | 5 | 10;
  readonly directBonusGuideKo: string;
  readonly platformActivityCredits: number;
  readonly platformCreditGuideKo: string;
  readonly legalNoticeKo: string;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

/**
 * 객관적 기여도·신뢰도 점수(0~100) 및 당사자 직접 정산 보너스 티어 추천 산식.
 * 정시 마감률(35) + 1회 승인률(25) + 검증 납품 횟수(20) + 응답 속도(10) + 3컷 트라이얼(10).
 */
export function evaluateObjectiveTrustAndBonusTier(
  input: ObjectiveTrustScoreInput,
): ObjectiveTrustBonusEvaluation {
  const onTimePoints = Math.round(clampPct(input.onTimeDeliveryRatePct) * 0.35);
  const cleanPassPoints = Math.round(clampPct(input.cleanPassRatePct) * 0.25);
  const safeHandoffs = Math.max(
    0,
    Math.round(Number.isFinite(input.verifiedHandoffCount) ? input.verifiedHandoffCount : 0),
  );
  const handoffPoints = Math.min(20, Math.round((Math.min(100, safeHandoffs) / 100) * 20));
  const safeResp = Number.isFinite(input.medianResponseMinutes)
    ? Math.max(1, input.medianResponseMinutes)
    : 999;
  const responsePoints =
    safeResp <= 10 ? 10 : safeResp <= 20 ? 8 : safeResp <= 30 ? 6 : safeResp <= 60 ? 3 : 1;
  const trialPoints = input.threeCutTrialPassed ? 10 : 0;

  const trustScore = Math.min(
    100,
    Math.max(0, onTimePoints + cleanPassPoints + handoffPoints + responsePoints + trialPoints),
  );
  const breakdown: ObjectiveTrustScoreBreakdown = {
    onTimePoints,
    cleanPassPoints,
    handoffPoints,
    responsePoints,
    trialPoints,
  };
  const legalNoticeKo =
    "에스크로 예치·결제 대행 없이 당사자 간 직접 정산 시 참고하는 투명 지표·권장 가이드예요.";

  if (trustScore >= 90 && input.threeCutTrialPassed) {
    return {
      trustScore,
      breakdown,
      tierId: "anchor-master",
      tierLabelKo: "스튜디오 앵커 (S)",
      recommendedDirectBonusPct: 10,
      directBonusGuideKo: "당사자 직접 정산 권장 보너스 +10%",
      platformActivityCredits: 50,
      platformCreditGuideKo: "플랫폼 무료 활동 크레딧 +50C",
      legalNoticeKo,
    };
  }
  if (trustScore >= 78 && input.threeCutTrialPassed) {
    return {
      trustScore,
      breakdown,
      tierId: "verified-pro",
      tierLabelKo: "검증 프로 (A)",
      recommendedDirectBonusPct: 5,
      directBonusGuideKo: "당사자 직접 정산 권장 보너스 +5%",
      platformActivityCredits: 35,
      platformCreditGuideKo: "플랫폼 무료 활동 크레딧 +35C",
      legalNoticeKo,
    };
  }
  if (trustScore >= 65 && input.threeCutTrialPassed) {
    return {
      trustScore,
      breakdown,
      tierId: "rising-verified",
      tierLabelKo: "온보딩 검증 (B)",
      recommendedDirectBonusPct: 0,
      directBonusGuideKo: "기본 합의 단가 직접 정산 권장 (연속 3회 무수정 시 +5% 검토)",
      platformActivityCredits: 25,
      platformCreditGuideKo: "플랫폼 무료 활동 크레딧 +25C",
      legalNoticeKo,
    };
  }
  return {
    trustScore,
    breakdown,
    tierId: "trial-onboarding",
    tierLabelKo: "3컷 트라이얼 대기 (C)",
    recommendedDirectBonusPct: 0,
    directBonusGuideKo: "유료 3컷 샘플 테스트 선행 후 당사자 직접 합의",
    platformActivityCredits: 20,
    platformCreditGuideKo: "공유 검수 인계 완료 시 무료 활동 크레딧 +20C",
    legalNoticeKo,
  };
}

export interface GlobalMatchBreakdown {
  readonly avatarId: string;
  readonly roleScore: number;
  readonly genreScore: number;
  readonly timezoneScore: number;
  readonly budgetScore: number;
  readonly trialAndComplianceScore: number;
  readonly totalScore: number;
  readonly timezoneOverlap: TimezoneOverlapResult;
  readonly trustEvaluation: ObjectiveTrustBonusEvaluation;
}

export function evaluateGlobalMatchBreakdown(
  party: PlazaRecruitmentParty,
  slot: PlazaPartySlot,
  avatar: PlazaAssistantAvatar,
  trustBadge?: PlazaTrustBadgeView,
): GlobalMatchBreakdown {
  const geo = getPlazaAvatarGeoMeta(avatar.id);
  const timezoneOverlap = calculateTimezoneOverlap(geo?.utcOffsetHours ?? 9);
  const trustSource = trustBadge ?? GLOBAL_DEFAULT_TRUST_BADGES[avatar.id];
  const threeCutTrialPassed = geo?.threeCutTrialPassed ?? true;

  const trustEvaluation = evaluateObjectiveTrustAndBonusTier({
    onTimeDeliveryRatePct: trustSource?.onTimeDeliveryRatePct ?? 90,
    cleanPassRatePct: trustSource?.cleanPassRatePct ?? 82,
    verifiedHandoffCount: trustSource?.verifiedHandoffCount ?? avatar.completedEpisodes,
    medianResponseMinutes: trustSource?.medianResponseMinutes ?? avatar.responseMinutes,
    threeCutTrialPassed,
  });

  const roleScore =
    avatar.roleCode === slot.roleCode ? 35 : avatar.secondaryRoleCodes.includes(slot.roleCode) ? 22 : 0;
  const genreScore = avatar.preferredGenres.includes(party.genre) ? 15 : 5;
  const timezoneScore =
    timezoneOverlap.syncTier === "realtime" ? 15 : timezoneOverlap.syncTier === "high-overlap" ? 10 : 5;
  const budgetScore =
    avatar.cutRateKrw <= slot.budgetPerCutKrw ? 15 : avatar.cutRateKrw <= slot.budgetPerCutKrw * 1.15 ? 8 : 0;
  const trialAndComplianceScore = Math.round((trustEvaluation.trustScore / 100) * 20);

  return {
    avatarId: avatar.id,
    roleScore,
    genreScore,
    timezoneScore,
    budgetScore,
    trialAndComplianceScore,
    totalScore: Math.min(100, roleScore + genreScore + timezoneScore + budgetScore + trialAndComplianceScore),
    timezoneOverlap,
    trustEvaluation,
  };
}

export interface ThreeCutTrialReadiness {
  readonly passedCount: number;
  readonly totalCount: number;
  readonly ready: boolean;
  readonly verdictKo: string;
}

export function evaluateThreeCutTrialReadiness(
  checkedIds: readonly string[],
): ThreeCutTrialReadiness {
  const unique = new Set(checkedIds);
  const passedCount = THREE_CUT_TRIAL_CHECKLIST.filter((item) => unique.has(item.id)).length;
  const totalCount = THREE_CUT_TRIAL_CHECKLIST.length;
  const ready = passedCount === totalCount;
  return {
    passedCount,
    totalCount,
    ready,
    verdictKo: ready
      ? "3컷 온보딩 트라이얼 4개 기준을 모두 충족해 본 회차 투입이 가능해요."
      : `필수 검수 기준 ${totalCount - passedCount}건이 남아 있어요. 미충족 항목을 먼저 보완해 주세요.`,
  };
}

export interface MilestoneReceiptInput {
  readonly partyId: string;
  readonly avatarId: string;
  readonly avatarNickname: string;
  readonly roleCode: ExtendedWebtoonRoleCode;
  readonly cutCount: number;
  readonly unitRateKrw: number;
  readonly recommendedDirectBonusPct: number;
  readonly rightsBomVerified: boolean;
  readonly trialPassed: boolean;
  readonly approvedAtIso?: string;
}

export interface MilestoneVerificationReceipt {
  readonly schema: "toonstudio.plaza-handoff-receipt/1";
  readonly feePct: 0;
  readonly settlementMode: "direct-peer-settlement-no-escrow";
  readonly partyId: string;
  readonly avatarId: string;
  readonly avatarNickname: string;
  readonly roleCode: ExtendedWebtoonRoleCode;
  readonly roleLabelKo: string;
  readonly cutCount: number;
  readonly unitRateKrw: number;
  readonly baseDirectAmountKrw: number;
  readonly recommendedDirectBonusPct: number;
  readonly recommendedBonusAmountKrw: number;
  readonly referenceDirectTotalKrw: number;
  readonly rightsBomVerified: boolean;
  readonly trialPassed: boolean;
  readonly approvedAtIso: string;
  readonly sha256Proof: string;
  readonly legalGuardKo: string;
}

/**
 * 중개 수수료 0% · 당사자 직접 정산용 SHA-256 검수·인계 영수증을 발급한다.
 */
export async function generateMilestoneVerificationReceipt(
  input: MilestoneReceiptInput,
): Promise<MilestoneVerificationReceipt> {
  const safeCuts = Math.max(1, Math.round(input.cutCount));
  const safeUnitRate = Math.max(0, Math.round(input.unitRateKrw));
  const safeBonusPct = Math.max(0, Math.min(20, Math.round(input.recommendedDirectBonusPct)));
  const baseDirectAmountKrw = safeCuts * safeUnitRate;
  const recommendedBonusAmountKrw = Math.round((baseDirectAmountKrw * safeBonusPct) / 100);
  const referenceDirectTotalKrw = baseDirectAmountKrw + recommendedBonusAmountKrw;
  const approvedAtIso = input.approvedAtIso ?? new Date().toISOString();
  const roleLabelKo = getDetailedWebtoonRole(input.roleCode).labelKo;

  const canonicalPayload = JSON.stringify({
    schema: "toonstudio.plaza-handoff-receipt/1",
    feePct: 0,
    settlementMode: "direct-peer-settlement-no-escrow",
    partyId: input.partyId,
    avatarId: input.avatarId,
    roleCode: input.roleCode,
    cutCount: safeCuts,
    unitRateKrw: safeUnitRate,
    recommendedDirectBonusPct: safeBonusPct,
    rightsBomVerified: input.rightsBomVerified,
    trialPassed: input.trialPassed,
    approvedAtIso,
  });

  const sha256Proof = await sha256Hex(canonicalPayload);

  return {
    schema: "toonstudio.plaza-handoff-receipt/1",
    feePct: 0,
    settlementMode: "direct-peer-settlement-no-escrow",
    partyId: input.partyId,
    avatarId: input.avatarId,
    avatarNickname: input.avatarNickname,
    roleCode: input.roleCode,
    roleLabelKo,
    cutCount: safeCuts,
    unitRateKrw: safeUnitRate,
    baseDirectAmountKrw,
    recommendedDirectBonusPct: safeBonusPct,
    recommendedBonusAmountKrw,
    referenceDirectTotalKrw,
    rightsBomVerified: input.rightsBomVerified,
    trialPassed: input.trialPassed,
    approvedAtIso,
    sha256Proof,
    legalGuardKo:
      "중개 수수료 0% · 에스크로 예치·결제 대행 없이 당사자 간 직접 정산 및 분쟁 예방 검수 증빙 전용 (전자금융거래법·직업안정법 준수)",
  };
}
