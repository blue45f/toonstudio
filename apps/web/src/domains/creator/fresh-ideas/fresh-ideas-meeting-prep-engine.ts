/**
 * fresh-ideas-meeting-prep-engine.ts — Deterministic v2.0 `prep-for-meetings` Engine (REQ-093):
 * Builds a 30-Second Glance Card + 4-Block Structured Brief ([01 Must Do], [02 Must Know],
 * [03 Watch Out], [04 Opening Move]) with <15m Walk-In Escape Hatch & Domain Sync Lenses.
 */

import type { FreshIdeaLensCardV2 } from "./fresh-ideas-lenses-engine";
import type { AdvisoryPanelReviewResult } from "./fresh-ideas-skill-chaining-engine";
import { deidentifyInternalDraftText, type ChainedSkillId } from "./fresh-ideas-quality-ecosystem";

export type ChainingTabId = "perspectives" | "energy" | "voice" | "meeting";

export function mapSkillIdToChainingTab(skillId: ChainedSkillId): ChainingTabId {
  if (skillId === "prep-for-meetings") return "meeting";
  if (skillId === "focus-my-energy") return "energy";
  if (skillId === "match-my-writing-style") return "voice";
  return "perspectives";
}

export type MeetingSyncTypeId = "editorial-review" | "episode-deadline" | "partner-ip-pitch";
export type MeetingTimeHorizonId = "standard-30m" | "walk-in-15m";

export interface MeetingGlanceCard {
  readonly contextAndGoalKo: string;
  readonly yourCoreMoveKo: string;
  readonly topRiskKo: string;
}

export interface MeetingPrepBriefResult {
  readonly syncType: MeetingSyncTypeId;
  readonly syncTypeLabelKo: string;
  readonly horizon: MeetingTimeHorizonId;
  readonly walkInEscapeHatchActive: boolean;
  readonly relayedFromAdvisory: boolean;
  readonly headerLineKo: string;
  readonly glanceCard: MeetingGlanceCard;
  readonly mustDoItemsKo: readonly string[];
  readonly mustKnowItemsKo: readonly string[];
  readonly watchOutItemsKo: readonly string[];
  readonly openingMoveKo: string;
  readonly preMeetingMemoHeadlineKo: string;
  readonly preMeetingMemoBodyKo: string;
  readonly clipboardBriefKo: string;
}

const SYNC_TYPE_LABELS_KO: Readonly<Record<MeetingSyncTypeId, string>> = {
  "editorial-review": "편집·검수 미팅",
  "episode-deadline": "주간 마감 싱크",
  "partner-ip-pitch": "외부 파트너·IP 피칭",
};

export function buildMeetingPrepBrief(params: {
  readonly sourceTitle: string;
  readonly lens: FreshIdeaLensCardV2;
  readonly syncType?: MeetingSyncTypeId;
  readonly horizon?: MeetingTimeHorizonId;
  readonly customCommitmentKo?: string;
  readonly relayedAdvisory?: AdvisoryPanelReviewResult | null;
  readonly preservedUrls?: readonly string[];
  readonly privacyMaskEnabled?: boolean;
}): MeetingPrepBriefResult {
  const {
    sourceTitle,
    lens,
    syncType = "editorial-review",
    horizon = "standard-30m",
    customCommitmentKo = "",
    relayedAdvisory = null,
    preservedUrls = [],
    privacyMaskEnabled = false,
  } = params;

  const mask = (text: string) => (privacyMaskEnabled ? deidentifyInternalDraftText(text) : text);
  const safeTitle = mask((sourceTitle ?? "").trim() || lens.headlineKo || "주간 스튜디오 기획안");
  const safeHeadline = mask(lens.headlineKo);
  const safeAngle = mask(lens.angleKo);
  const trimmedCommitment = customCommitmentKo.trim();
  const safeCommitment = trimmedCommitment ? mask(trimmedCommitment) : "";
  const walkInEscapeHatchActive = horizon === "walk-in-15m";
  const syncTypeLabelKo = SYNC_TYPE_LABELS_KO[syncType];

  const sourceTag =
    preservedUrls.length > 0
      ? `원문 시드 및 연결 출처 ${preservedUrls.length}건`
      : "스튜디오 원문 시드 · 현재 선택 렌즈";

  const headerLineKo = `${safeTitle} · ${syncTypeLabelKo} · ${
    walkInEscapeHatchActive ? "15분 직전 입실 긴급 모드" : "표준 사전 브리프"
  } · 근거: ${sourceTag}`;

  const contextAndGoalKo =
    syncType === "partner-ip-pitch"
      ? `[${lens.indexTag} · ${lens.labelKo}] 제안을 바탕으로 파일럿 적용 범위와 2차 저작물 권리 경계를 오늘 회의에서 확정해야 해요.`
      : syncType === "episode-deadline"
        ? `마감 버퍼를 침범하지 않는 선에서 [${safeHeadline}] 공정을 이번 회차 어디까지 반영할지 우선순위를 잠그는 자리예요.`
        : `반복되는 검수 수정 루프를 줄이기 위해 [${safeHeadline}] 기준선을 담당자 전원과 단일 합의로 맞추는 검수 싱크예요.`;

  const yourCoreMoveKo = safeCommitment
    ? `본인 담당 확인됨: "${safeCommitment}" 이행 현황을 첫 안건으로 먼저 공유하고 이번 회차 완료(Done) 기준선을 잠그세요.`
    : `추가 공수(${lens.effortTagKo}) 상한을 먼저 제시하고 단일 회차 파일럿 1건에만 우선 적용하자고 제안하세요.`;

  const topRiskKo =
    syncType === "partner-ip-pitch"
      ? "비식별 마스킹 전 내부 수치나 미확정 단가가 구두로 먼저 노출되면 계약 협상 기준선이 불리하게 고정될 수 있어요."
      : syncType === "episode-deadline"
        ? "마감 직전 전체 컷 일괄 변경으로 번지면 식자·후보정 병목이 겹쳐 주간 세이브 버퍼가 소진될 위험이 커요."
        : "검수 기준 문장 없이 구두 인상평만 오가면 동일 구간 재작업이 2회 이상 반복될 수 있어요.";

  const mustDoStandard: readonly string[] = safeCommitment
    ? [
        `[본인 담당 확인됨] ${safeCommitment} — 회의 시작 전 수치·샘플 링크 1줄 준비`,
        `[${lens.indexTag} · ${lens.labelKo}] 파일럿 적용 범위를 핵심 1개 구간(${lens.effortTagKo})으로 한정하는 기준안 지참`,
      ]
    : [
        `[${lens.indexTag} · ${lens.labelKo}] 핵심 명제("${safeHeadline}")와 적용 제외 경계 1줄 메모 준비`,
        `이번 주 파일럿 담당자 1명 및 완료 판정 기준(재검수 1회 이하) 초안 지참`,
      ];

  const mustDoWalkIn: readonly string[] = [
    safeCommitment
      ? `[입실 직전 구두 답변 1건] "${safeCommitment}" 현재 상태와 완료 시점만 한 문장으로 먼저 밝히세요 (장시간 문서 보강 생략).`
      : `[입실 직전 구두 제안 1건] "${safeHeadline}" 방향을 이번 회차 핵심 1개 구간에만 30분 상한으로 시험 적용하자고 바로 말하세요.`,
  ];

  const mustDoItemsKo = Object.freeze(walkInEscapeHatchActive ? mustDoWalkIn : mustDoStandard);

  const boundaryNote = mask(
    lens.falsifiableBoundaryKo ?? "기존 마감 버퍼 1일을 침범하지 않는 범위에서만 파일럿 적용",
  );

  const mustKnowItemsKo = Object.freeze([
    ...(relayedAdvisory
      ? [`5인 자문단 표결 반영 (${relayedAdvisory.voteSummaryKo}): ${mask(relayedAdvisory.consensusVerdictKo)}`]
      : []),
    `핵심 전환 각도: ${safeAngle}`,
    `합의된 안전 경계: ${boundaryNote}`,
    ...(preservedUrls.length > 0 ? [`참조 출처 보존됨: ${preservedUrls.join(", ")}`] : []),
  ]);

  const watchOutItemsKo = Object.freeze([
    relayedAdvisory ? `자문단 반전 임계치 주의: ${mask(relayedAdvisory.decisionFlipThresholdKo)}` : topRiskKo,
    ...(safeCommitment
      ? [`미회신 주의: "${safeCommitment}" 관련 후속 확인이 늦어지면 다음 검수 승인 게이트가 밀릴 수 있어요.`]
      : ["범위 확장 경계: 전체 회차 동시 개편 요구가 나오면 다음 주 오전 집중 구간 안건으로 분리 배정하세요."]),
  ]);

  const openingMoveKo =
    syncType === "partner-ip-pitch"
      ? `"오늘 15분 안에 [${safeTitle}] 파일럿 1건의 공개 범위와 권리 귀속 기준선부터 먼저 확정하고 세부 일정으로 넘어가시죠."`
      : syncType === "episode-deadline"
        ? `"마감 버퍼 보호를 위해 오늘 싱크에서는 [${lens.labelKo}] 적용 구간 1곳과 제외 구간부터 5분 안에 먼저 잠그고 시작할게요."`
        : `"재작업 루프를 막기 위해 오늘 검수에서는 [${lens.labelKo}] 통과 기준 1줄부터 먼저 합의하고 컷별 피드백을 보시죠."`;

  const clipboardBriefKo = [
    `[30초 회의·검수 브리프] ${headerLineKo}`,
    "",
    "30-Second Glance Card",
    `- Context & Goal: ${contextAndGoalKo}`,
    `- Your Core Move: ${yourCoreMoveKo}`,
    `- Top Risk: ${topRiskKo}`,
    "",
    "[01 Must Do]",
    ...mustDoItemsKo.map((item) => `- [ ] ${item}`),
    "",
    "[02 Must Know]",
    ...mustKnowItemsKo.map((item) => `- ${item}`),
    "",
    "[03 Watch Out]",
    ...watchOutItemsKo.map((item) => `- ${item}`),
    "",
    "[04 Opening Move]",
    openingMoveKo,
  ].join("\n");

  const preMeetingMemoHeadlineKo = `[사전 안건 공유] ${safeTitle} — ${lens.labelKo} 기준선 합의 건`;
  const preMeetingMemoBodyKo = `${contextAndGoalKo} 핵심 준비 사항은 ${mustDoItemsKo[0]}이며, ${watchOutItemsKo[0]}`;

  return Object.freeze({
    syncType,
    syncTypeLabelKo,
    horizon,
    walkInEscapeHatchActive,
    relayedFromAdvisory: Boolean(relayedAdvisory),
    headerLineKo,
    glanceCard: Object.freeze({
      contextAndGoalKo,
      yourCoreMoveKo,
      topRiskKo,
    }),
    mustDoItemsKo,
    mustKnowItemsKo,
    watchOutItemsKo,
    openingMoveKo,
    preMeetingMemoHeadlineKo,
    preMeetingMemoBodyKo,
    clipboardBriefKo,
  });
}
