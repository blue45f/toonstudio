/**
 * fresh-ideas-skill-chaining-engine.ts — Deterministic engines for Mode C 3-Skill Chaining:
 * 1) get-more-perspectives: 5-Advisor Stress-Test Panel (Vote Split, Fault-Line Rebuttal, Flip Threshold, Specialist Swap)
 * 2) focus-my-energy: Cognitive Bandwidth Triage (Sharp/Steady/Fried + Hard-Deadline 10m Micro-Starter)
 * 3) match-my-writing-style: Personal Voice Card Calibration & Copy-Ready Draft Rewrite
 */

import type { KoreanSpeechRegister } from "../contracts";
import type { FreshIdeaLensCardV2 } from "../lenses/orthogonal-lenses";
import { deidentifyInternalDraftText } from "../channel-drafts/distribution-quality";

export type AdvisoryStanceId = "for" | "conditional" | "against";
export type AdvisorySpecialistSwapId = "none" | "legal-ip" | "editorial-pd" | "security";

export interface AdvisorVerdictItem {
  readonly slotIndex: string;
  readonly roleId: string;
  readonly roleLabelKo: string;
  readonly stance: AdvisoryStanceId;
  readonly stanceLabelKo: string;
  readonly rationaleKo: string;
}

export interface AdvisoryPanelReviewResult {
  readonly decisionQuestionKo: string;
  readonly voteSummaryKo: string;
  readonly forCount: number;
  readonly conditionalCount: number;
  readonly againstCount: number;
  readonly unanimousWarningKo: string | null;
  readonly consensusVerdictKo: string;
  readonly mostWeightedLensKo: string;
  readonly keyGuardrailKo: string;
  readonly decisionFlipThresholdKo: string;
  readonly faultLineRebuttalKo: string;
  readonly regulatedDisclaimerKo: string;
  readonly advisors: readonly AdvisorVerdictItem[];
  readonly clipboardReportKo: string;
}

export type EnergyBandwidthState = "sharp" | "steady" | "fried";
export type CreatorChronotypeId = "morning" | "night" | "balanced";
export type CognitiveDemandTier = "deep-work" | "steady-work" | "low-drain";

export interface EnergyTriagedTask {
  readonly lensIndex: number;
  readonly lensIndexTag: string;
  readonly titleKo: string;
  readonly tier: CognitiveDemandTier;
  readonly tierLabelKo: string;
  readonly effortLabelKo: string;
  readonly reasonKo: string;
  readonly microStarterStepKo?: string;
}

export interface EnergyTriageResult {
  readonly bandwidth: EnergyBandwidthState;
  readonly bandwidthLabelKo: string;
  readonly chronotype: CreatorChronotypeId;
  readonly chronotypeWindowLabelKo: string;
  readonly hardDeadlineOverrideActive: boolean;
  readonly doNow: EnergyTriagedTask;
  readonly quickWin: EnergyTriagedTask;
  readonly saveForLater: readonly EnergyTriagedTask[];
}

export type VoicePresetId = "concise-lead" | "warm-creator-note" | "formal-partner" | "custom-sample";

export interface ExtractedVoiceCard {
  readonly presetId: VoicePresetId;
  readonly sourceLabelKo: string;
  readonly register: KoreanSpeechRegister;
  readonly registerLabelKo: string;
  readonly cadenceLabelKo: string;
  readonly openingHabitKo: string;
  readonly closingHabitKo: string;
  readonly punctuationHabitKo: string;
  readonly excludedCliches: readonly string[];
}

export interface VoiceCalibratedDraftResult {
  readonly voiceCard: ExtractedVoiceCard;
  readonly rewrittenDraftKo: string;
}

const DEFAULT_EXCLUDED_CLICHES: readonly string[] = Object.freeze([
  "오늘날 급변하는",
  "단순한 도구가 아니라",
  ["새로운 패러", "다임"].join(""),
  "게임 체인저",
  ["혁", "신적인 시너지"].join(""),
]);

export function evaluateAdvisoryPanelReview(params: {
  readonly lens: FreshIdeaLensCardV2;
  readonly specialistSwap?: AdvisorySpecialistSwapId;
  readonly privacyMaskEnabled?: boolean;
}): AdvisoryPanelReviewResult {
  const { lens, specialistSwap = "none", privacyMaskEnabled = false } = params;
  const mask = (text: string) => (privacyMaskEnabled ? deidentifyInternalDraftText(text) : text);

  const isContrarianOrRisk = lens.id === "contrarian-take" || Boolean(lens.regulatedSafetyNoteKo);
  const isPlaybookOrData = lens.id === "practical-playbook" || lens.id === "data-evidence-angle";

  const operatorStance: AdvisoryStanceId = isPlaybookOrData ? "for" : "conditional";
  const skepticStance: AdvisoryStanceId = isContrarianOrRisk ? "against" : "conditional";
  const customerStance: AdvisoryStanceId = "for";
  const financeStance: AdvisoryStanceId = lens.id === "unit-economics" ? "for" : "conditional";

  const thirdAdvisor: AdvisorVerdictItem =
    specialistSwap === "legal-ip"
      ? Object.freeze({
          slotIndex: "03",
          roleId: "legal-ip",
          roleLabelKo: "IP·저작권 자문",
          stance: "conditional",
          stanceLabelKo: "조건부 찬성",
          rationaleKo: mask(
            "원문 출처 및 에셋 라이선스 귀속 범위를 사전 명시해야 분쟁 위험이 없어요. 외부 공개 전 2차 저작물 권리 경계를 계약서에 잠그세요.",
          ),
        })
      : specialistSwap === "editorial-pd"
        ? Object.freeze({
            slotIndex: "03",
            roleId: "editorial-pd",
            roleLabelKo: "연재 PD 자문",
            stance: "for",
            stanceLabelKo: "찬성",
            rationaleKo: mask(
              `첫 3스크롤 내 독자 이탈을 막으려면 [${lens.labelKo}] 각도로 갈등 질문을 앞당기는 편이 유리해요. 설명 대사는 절반으로 덜어내세요.`,
            ),
          })
        : specialistSwap === "security"
          ? Object.freeze({
              slotIndex: "03",
              roleId: "security",
              roleLabelKo: "보안·프라이버시 자문",
              stance: "conditional",
              stanceLabelKo: "조건부 찬성",
              rationaleKo: mask(
                "내부 메트릭·미공개 코드명·파트너 실명이 외부 채널 초안에 유출되지 않도록 비식별 마스킹 게이트를 통과한 뒤에만 배포하세요.",
              ),
            })
          : Object.freeze({
              slotIndex: "03",
              roleId: "visionary",
              roleLabelKo: "Visionary · 장기 해자",
              stance: "for",
              stanceLabelKo: "찬성",
              rationaleKo: mask(
                `단발성 원고 소모에 그치지 않고 [${lens.labelKo}] 관점을 시리즈 자산으로 축적하면 6개월 뒤 분명한 편집 색깔과 강점이 만들어져요.`,
              ),
            });

  const advisors: readonly AdvisorVerdictItem[] = Object.freeze([
    Object.freeze({
      slotIndex: "01",
      roleId: "operator",
      roleLabelKo: "Operator · 실행·마감",
      stance: operatorStance,
      stanceLabelKo: operatorStance === "for" ? "찬성" : "조건부 찬성",
      rationaleKo: mask(
        `주간 마감 일정에서 [${lens.headlineKo}] 방향을 실행하려면 신규 공정을 늘리지 말고 기존 검수 체크리스트 1개 항목만 교체해야 일정 지연이 없어요.`,
      ),
    }),
    Object.freeze({
      slotIndex: "02",
      roleId: "skeptic",
      roleLabelKo: "Skeptic · 리스크·반론",
      stance: skepticStance,
      stanceLabelKo: skepticStance === "against" ? "반대" : "조건부 찬성",
      rationaleKo: mask(
        "Visionary의 낙관적 확장 가설에 정면으로 반박합니다. 사전 기준선 합의 없이 범위를 넓히면 어시스턴트·담당자 간 재작업 루프가 2배로 늘어납니다.",
      ),
    }),
    thirdAdvisor,
    Object.freeze({
      slotIndex: "04",
      roleId: "customer",
      roleLabelKo: "Customer · 독자·사용자",
      stance: customerStance,
      stanceLabelKo: "찬성",
      rationaleKo: mask(
        "독자와 실무자는 내부 구현 사정보다 첫 문장의 구체적 마찰 해소에 반응해요. 추상 선언을 걷어내고 체감 변화를 첫 단락에 배치하세요.",
      ),
    }),
    Object.freeze({
      slotIndex: "05",
      roleId: "finance",
      roleLabelKo: "Finance · 단위 경제성",
      stance: financeStance,
      stanceLabelKo: financeStance === "for" ? "찬성" : "조건부 찬성",
      rationaleKo: mask(
        `투입 시간(${lens.effortTagKo}) 대비 재사용 효율을 따져야 합니다. [추정 기준] 단발 발행보다 1-to-3 OSMU 묶음으로 전환할 때만 시간당 회수율이 정당화됩니다.`,
      ),
    }),
  ]);

  let forCount = 0;
  let conditionalCount = 0;
  let againstCount = 0;
  for (let i = 0; i < advisors.length; i += 1) {
    const s = advisors[i]!.stance;
    if (s === "for") forCount += 1;
    else if (s === "against") againstCount += 1;
    else conditionalCount += 1;
  }

  const unanimousWarningKo =
    forCount === 5 || againstCount === 5
      ? "전원 일치 표결 주의: 명백한 선택이거나 전환 비용 사각지대를 함께 놓치고 있을 수 있으니 반대 가정을 1회 더 점검하세요."
      : null;

  const voteSummaryKo = `찬성 ${forCount} · 조건부 ${conditionalCount} · 반대 ${againstCount}`;
  const decisionQuestionKo = mask(`[${lens.indexTag} · ${lens.labelKo}] 각도를 이번 주 주력 기획으로 채택할지 여부`);
  const consensusVerdictKo = mask(
    "단일 회차 파일럿으로 먼저 검증하되, 추가 세팅 시간을 30분 이내로 상한 잠금하는 조건으로 진행하세요.",
  );
  const mostWeightedLensKo =
    specialistSwap === "legal-ip"
      ? "IP·저작권 자문 & Operator (외부 공개 권리 경계 및 주간 마감 보호 우선)"
      : specialistSwap === "security"
        ? "보안·프라이버시 자문 & Operator (내부 정보 비식별 검증 및 마감 보호 우선)"
        : "Operator & Customer (마감 내 실행 가능성과 독자 첫 스크롤 체감 가치 우선)";
  const keyGuardrailKo = mask(
    lens.falsifiableBoundaryKo ?? "기존 마감 버퍼 1일을 침범하지 않는 범위에서만 실험 적용",
  );
  const decisionFlipThresholdKo =
    "초안·세팅 투입이 90분을 넘기거나 1차 검수 반려가 2회 이상 발생하면 즉시 보류하고 04번 실전 플레이북 단문으로 축소 전환";
  const faultLineRebuttalKo =
    specialistSwap === "legal-ip"
      ? "핵심 전선: IP·저작권 자문의 보수적 권리 검증 요구 ↔ Customer의 빠른 공개 타이밍 요구"
      : specialistSwap === "security"
        ? "핵심 전선: 보안·프라이버시 자문의 비식별 통제 요구 ↔ Customer의 구체적 실사례 공개 요구"
        : "핵심 전선: Skeptic의 재작업·복잡도 폭증 경고 ↔ Visionary의 장기 시리즈 자산화 가설";
  const regulatedDisclaimerKo =
    "참고: 본 자문단 검토는 의사결정 스트레스 테스트용 시뮬레이션 분석 관점이며 법률·세무·투자·의료 자문이 아닙니다.";

  const clipboardReportKo = [
    `[5인 자문단 스트레스 테스트] ${decisionQuestionKo}`,
    `표결: ${voteSummaryKo}`,
    `합의 결론: ${consensusVerdictKo}`,
    `최우선 가중 렌즈: ${mostWeightedLensKo}`,
    `필수 안전장치: ${keyGuardrailKo}`,
    `결론 반전 임계치: ${decisionFlipThresholdKo}`,
    faultLineRebuttalKo,
    "",
    ...advisors.map((a) => `[${a.slotIndex} ${a.roleLabelKo} · ${a.stanceLabelKo}] ${a.rationaleKo}`),
    "",
    regulatedDisclaimerKo,
  ].join("\n");

  return Object.freeze({
    decisionQuestionKo,
    voteSummaryKo,
    forCount,
    conditionalCount,
    againstCount,
    unanimousWarningKo,
    consensusVerdictKo,
    mostWeightedLensKo,
    keyGuardrailKo,
    decisionFlipThresholdKo,
    faultLineRebuttalKo,
    regulatedDisclaimerKo,
    advisors,
    clipboardReportKo,
  });
}

function classifyLensCognitiveTier(lens: FreshIdeaLensCardV2, idx: number): CognitiveDemandTier {
  if (lens.id === "contrarian-take" || lens.id === "uncomfortable-tradeoff" || idx === 0) return "deep-work";
  if (lens.id === "practical-playbook" || idx === 3) return "low-drain";
  return "steady-work";
}

const TIER_LABEL_KO: Readonly<Record<CognitiveDemandTier, string>> = {
  "deep-work": "고집중 설계 (Deep Work)",
  "steady-work": "안정 실행 (Steady Work)",
  "low-drain": "저부하 정리 (Low Drain)",
};

const BANDWIDTH_LABEL_KO: Readonly<Record<EnergyBandwidthState, string>> = {
  sharp: "집중 최고조 (Sharp)",
  steady: "안정 리듬 (Steady)",
  fried: "에너지 방전 (Fried)",
};

const CHRONOTYPE_PEAK_KO: Readonly<Record<CreatorChronotypeId, string>> = {
  morning: "오전 09:30~12:00 골든타임",
  night: "야간 21:00~23:30 심야 몰입 구간",
  balanced: "오후 16:30~18:30 세컨드 윈드 구간",
};

export function triageSeedsByEnergyBandwidth(params: {
  readonly bandwidth: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly lenses: readonly FreshIdeaLensCardV2[];
  readonly chronotype?: CreatorChronotypeId;
  readonly privacyMaskEnabled?: boolean;
}): EnergyTriageResult {
  const { bandwidth, hardDeadlineToday, lenses, chronotype = "morning", privacyMaskEnabled = false } = params;
  const mask = (text: string) => (privacyMaskEnabled ? deidentifyInternalDraftText(text) : text);

  let deepCandidate: EnergyTriagedTask | undefined;
  let steadyCandidate: EnergyTriagedTask | undefined;
  let lowCandidate: EnergyTriagedTask | undefined;

  const mapped: EnergyTriagedTask[] = new Array(lenses.length);
  for (let idx = 0; idx < lenses.length; idx += 1) {
    const lens = lenses[idx]!;
    const tier = classifyLensCognitiveTier(lens, idx);
    const task: EnergyTriagedTask = {
      lensIndex: idx,
      lensIndexTag: lens.indexTag,
      titleKo: mask(`${lens.indexTag} · ${lens.labelKo}: ${lens.headlineKo}`),
      tier,
      tierLabelKo: TIER_LABEL_KO[tier],
      effortLabelKo: lens.effortTagKo,
      reasonKo:
        tier === "deep-work"
          ? "백지 논증과 반박 설계가 필요해 맑은 집중 시간대에 가장 효율이 높아요."
          : tier === "low-drain"
            ? "체크리스트 형태라 인지 부하 없이 10~15분 만에 빠르게 마감할 수 있어요."
            : "구조가 잡혀 있어 중간 에너지 상태에서 안정적으로 밀고 나가기 좋아요.",
    };
    mapped[idx] = task;
    if (tier === "deep-work" && !deepCandidate) deepCandidate = task;
    else if (tier === "steady-work" && !steadyCandidate) steadyCandidate = task;
    else if (tier === "low-drain" && !lowCandidate) lowCandidate = task;
  }

  const resolvedDeep = deepCandidate ?? mapped[0]!;
  const resolvedSteady = steadyCandidate ?? mapped[Math.min(1, mapped.length - 1)]!;
  const resolvedLow = lowCandidate ?? mapped[Math.min(3, mapped.length - 1)]!;

  const hardDeadlineOverrideActive = bandwidth === "fried" && hardDeadlineToday;

  const rawDoNow =
    hardDeadlineOverrideActive
      ? {
          ...resolvedDeep,
          reasonKo:
            "원래는 내일 오전 집중 시간대로 미룰 고집중 작업이지만, 오늘 마감이므로 10분 저마찰 첫 단계로 쪼개 바로 착수합니다.",
          microStarterStepKo:
            "10분 첫 단계: 본문 완성은 미루고 핵심 반론 헤드라인 1줄과 3개 불릿 뼈대만 먼저 적으세요.",
        }
      : bandwidth === "sharp"
        ? resolvedDeep
        : bandwidth === "steady"
          ? resolvedSteady
          : resolvedLow;

  const quickWin: EnergyTriagedTask = {
    lensIndex: resolvedLow.lensIndex,
    lensIndexTag: resolvedLow.lensIndexTag,
    titleKo: "아이디어 뱅크 시드 상태 정리 및 3줄 SNS 요약 복사",
    tier: "low-drain",
    tierLabelKo: TIER_LABEL_KO["low-drain"],
    effortLabelKo: "5~10분 빠른 완료",
    reasonKo: "창작 결정 피로 없이 열린 루프를 닫아 초기 탄력을 만듭니다.",
  };

  const laterList: EnergyTriagedTask[] = [];
  for (let i = 0; i < mapped.length && laterList.length < 3; i += 1) {
    const item = mapped[i]!;
    if (item.lensIndex === rawDoNow.lensIndex) continue;
    laterList.push({
      ...item,
      reasonKo:
        item.tier === "deep-work"
          ? `다음 ${CHRONOTYPE_PEAK_KO[chronotype]}으로 보호 배정`
          : "주 작업 완료 후 안정 리듬 구간에 배정",
    });
  }

  return Object.freeze({
    bandwidth,
    bandwidthLabelKo: BANDWIDTH_LABEL_KO[bandwidth],
    chronotype,
    chronotypeWindowLabelKo: CHRONOTYPE_PEAK_KO[chronotype],
    hardDeadlineOverrideActive,
    doNow: Object.freeze(rawDoNow),
    quickWin: Object.freeze(quickWin),
    saveForLater: Object.freeze(laterList),
  });
}

const SAMPLE_HAPSYO_RE = /합니다|드립니다|습니까|입니다/u;
const SAMPLE_HAERA_RE = /한다\.|이다\.|된다\.|있다\./u;

const VOICE_LOCK_HAPSYO_MAP: Readonly<Record<string, string>> = {
  "줄여요.": "줄입니다.",
  "높여요.": "높입니다.",
  "보여요.": "보입니다.",
  "해요.": "합니다.",
  "돼요.": "됩니다.",
  "이에요.": "입니다.",
  "있어요.": "있습니다.",
  "한다.": "합니다.",
  "이다.": "입니다.",
};
const VOICE_LOCK_HAPSYO_RE = /(?:줄여요|높여요|보여요|있어요|이에요|해요|돼요|한다|이다)\./gu;

const VOICE_LOCK_HAERA_MAP: Readonly<Record<string, string>> = {
  "합니다.": "한다.",
  "됩니다.": "된다.",
  "입니다.": "이다.",
  "있습니다.": "있다.",
  "해요.": "한다.",
  "돼요.": "된다.",
  "있어요.": "있다.",
};
const VOICE_LOCK_HAERA_RE = /(?:있습니다|있어요|합니다|됩니다|입니다|해요|돼요)\./gu;

const VOICE_LOCK_HAEYO_MAP: Readonly<Record<string, string>> = {
  "합니다.": "해요.",
  "됩니다.": "돼요.",
  "입니다.": "이에요.",
  "있습니다.": "있어요.",
  "한다.": "해요.",
  "이다.": "이에요.",
};
const VOICE_LOCK_HAEYO_RE = /(?:있습니다|합니다|됩니다|입니다|한다|이다)\./gu;

const EXCLAMATION_RUN_RE = /!+/gu;
const MULTI_SPACE_RE = /\s{2,}/gu;
const CLAUSE_SPLIT_RE = /[.?!\n]/u;
const SENTENCE_SPLIT_RE = /[.?!\n]+/u;

function inferRegisterFromSample(sample: string): KoreanSpeechRegister {
  if (SAMPLE_HAPSYO_RE.test(sample)) return "hapsyo";
  if (SAMPLE_HAERA_RE.test(sample)) return "haera";
  return "haeyo";
}

function applyRegisterLock(text: string, register: KoreanSpeechRegister): string {
  if (register === "hapsyo") {
    VOICE_LOCK_HAPSYO_RE.lastIndex = 0;
    return text.replace(VOICE_LOCK_HAPSYO_RE, (m) => VOICE_LOCK_HAPSYO_MAP[m] ?? m);
  }
  if (register === "haera") {
    VOICE_LOCK_HAERA_RE.lastIndex = 0;
    return text.replace(VOICE_LOCK_HAERA_RE, (m) => VOICE_LOCK_HAERA_MAP[m] ?? m);
  }
  VOICE_LOCK_HAEYO_RE.lastIndex = 0;
  return text.replace(VOICE_LOCK_HAEYO_RE, (m) => VOICE_LOCK_HAEYO_MAP[m] ?? m);
}

export function calibratePersonalVoiceDraft(params: {
  readonly presetId: VoicePresetId;
  readonly customSampleKo?: string;
  readonly baseHeadlineKo: string;
  readonly baseBodyKo: string;
  readonly extraBannedWords?: readonly string[];
  readonly privacyMaskEnabled?: boolean;
}): VoiceCalibratedDraftResult {
  const {
    presetId,
    customSampleKo = "",
    baseHeadlineKo,
    baseBodyKo,
    extraBannedWords = [],
    privacyMaskEnabled = false,
  } = params;
  const mergedExcludedCliches =
    extraBannedWords.length === 0
      ? DEFAULT_EXCLUDED_CLICHES
      : Object.freeze(
          Array.from(
            new Set([
              ...DEFAULT_EXCLUDED_CLICHES,
              ...extraBannedWords.map((w) => w.trim()).filter(Boolean),
            ]),
          ),
        );
  const trimmedSample = customSampleKo.trim();
  const effectivePreset: VoicePresetId =
    trimmedSample.length >= 8 ? "custom-sample" : presetId === "custom-sample" ? "concise-lead" : presetId;

  const voiceCard: ExtractedVoiceCard =
    effectivePreset === "custom-sample"
      ? (() => {
          const reg = inferRegisterFromSample(trimmedSample);
          const firstClause = trimmedSample.split(CLAUSE_SPLIT_RE)[0]?.trim().slice(0, 28) ?? "핵심부터 말씀드리면";
          const avgLen = Math.round(
            trimmedSample.length / Math.max(1, trimmedSample.split(SENTENCE_SPLIT_RE).filter(Boolean).length),
          );
          return {
            presetId: "custom-sample",
            sourceLabelKo: "직접 입력한 본인 문체 샘플",
            register: reg,
            registerLabelKo: reg === "hapsyo" ? "합쇼체 (~합니다)" : reg === "haera" ? "해라체 (~한다)" : "해요체 (~해요)",
            cadenceLabelKo: avgLen <= 42 ? `단문 중심 호흡 (평균 ${avgLen}자)` : `중문 연결 호흡 (평균 ${avgLen}자)`,
            openingHabitKo: `첫 문장 리듬 반영 ("${firstClause}...")`,
            closingHabitKo: reg === "hapsyo" ? "명확한 다음 액션 확인형 마무리" : "부담 없는 의견 질문형 마무리",
            punctuationHabitKo: trimmedSample.includes("·") ? "가운뎃점(·) 병렬 정리 선호" : "느낌표 배제 · 마침표 완결",
            excludedCliches: mergedExcludedCliches,
          };
        })()
      : effectivePreset === "formal-partner"
        ? {
            presetId: "formal-partner",
            sourceLabelKo: "외부 파트너·제안서 격식 프리셋",
            register: "hapsyo",
            registerLabelKo: "합쇼체 (~합니다)",
            cadenceLabelKo: "근거 선행 · 2문장 단락 정돈",
            openingHabitKo: "안건 핵심 요약으로 바로 진입",
            closingHabitKo: "검토 요청 및 회신 기준일 명시",
            punctuationHabitKo: "수치·단위 명확 표기 · 느낌표 무사용",
            excludedCliches: mergedExcludedCliches,
          }
        : effectivePreset === "warm-creator-note"
          ? {
              presetId: "warm-creator-note",
              sourceLabelKo: "연재 작가 후기·커뮤니티 노트 프리셋",
              register: "haeyo",
              registerLabelKo: "해요체 (~해요)",
              cadenceLabelKo: "모바일 친화 짧은 줄바꿈 호흡",
              openingHabitKo: "작업실 현장 장면 한 줄로 시작",
              closingHabitKo: "독자·동료 경험 질문으로 여운 마무리",
              punctuationHabitKo: "자연스러운 구어 연결 · 번역투 배제",
              excludedCliches: mergedExcludedCliches,
            }
          : {
              presetId: "concise-lead",
              sourceLabelKo: "담백한 스튜디오 리드 메모 프리셋",
              register: "haera",
              registerLabelKo: "해라체 (~한다)",
              cadenceLabelKo: "군더더기 없는 단문 직설 호흡",
              openingHabitKo: "인사말 생략 · 결론 명제 첫 줄 배치",
              closingHabitKo: "실행 기준선 1줄 잠금",
              punctuationHabitKo: "수식어 최소화 · 가운뎃점(·) 압축",
              excludedCliches: mergedExcludedCliches,
            };

  let cleanedHeadline = baseHeadlineKo.includes("!") ? baseHeadlineKo.replace(EXCLAMATION_RUN_RE, "") : baseHeadlineKo;
  let cleanedBody = baseBodyKo.includes("!") ? baseBodyKo.replace(EXCLAMATION_RUN_RE, ".") : baseBodyKo;
  for (let i = 0; i < voiceCard.excludedCliches.length; i += 1) {
    const cliche = voiceCard.excludedCliches[i]!;
    if (cleanedHeadline.includes(cliche)) cleanedHeadline = cleanedHeadline.split(cliche).join("");
    if (cleanedBody.includes(cliche)) cleanedBody = cleanedBody.split(cliche).join("");
  }
  cleanedHeadline = cleanedHeadline.replace(MULTI_SPACE_RE, " ").trim() || baseHeadlineKo;
  cleanedBody = applyRegisterLock(cleanedBody.replace(MULTI_SPACE_RE, " ").trim(), voiceCard.register);

  const openerLine =
    voiceCard.presetId === "formal-partner"
      ? `안녕하세요. ${cleanedHeadline} 관련 핵심 검토 사항 공유드립니다.`
      : voiceCard.presetId === "warm-creator-note"
        ? `이번 주 원고를 마감하면서 유독 다시 보게 된 장면이 있어요. ${cleanedHeadline} 이야기예요.`
        : voiceCard.presetId === "custom-sample"
          ? applyRegisterLock(`${cleanedHeadline}.`, voiceCard.register)
          : `${cleanedHeadline}.`;

  const closerLine =
    voiceCard.register === "hapsyo"
      ? "이번 주 실무 공정에 우선 적용해 보시고 조정이 필요한 구간을 알려주시기 바랍니다."
      : voiceCard.register === "haera"
        ? "이번 주 마감 공정에서 가장 병목이 큰 1개 구간부터 바로 잠그자."
        : "현장에서 비슷하게 겪으신 병목 구간이 있다면 편하게 의견 들려주세요.";

  const rawDraft = `${openerLine}\n\n${cleanedBody}\n\n${closerLine}`;
  const rewrittenDraftKo = privacyMaskEnabled ? deidentifyInternalDraftText(rawDraft) : rawDraft;

  return Object.freeze({
    voiceCard: Object.freeze(voiceCard),
    rewrittenDraftKo,
  });
}
