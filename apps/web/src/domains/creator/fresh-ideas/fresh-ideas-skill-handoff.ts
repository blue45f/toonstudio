/**
 * Structured `@skill` Ecosystem Handoff Packet Builder (REQ-091 ~ REQ-094, REQ-088).
 * Generates ready-to-paste, de-identification-aware Korean prompts for:
 * - match-my-writing-style (REQ-091)
 * - get-more-perspectives (REQ-092)
 * - prep-for-meetings (REQ-093)
 * - focus-my-energy (REQ-094)
 */

import type { KoreanSpeechRegister, TargetChannelId } from "./fresh-ideas-contracts";
import type { FreshIdeaLensCardV2 } from "./fresh-ideas-lenses-engine";
import { deidentifyInternalDraftText } from "./fresh-ideas-quality-ecosystem";

export type ChainedSkillId =
  | "match-my-writing-style"
  | "get-more-perspectives"
  | "prep-for-meetings"
  | "focus-my-energy";

export interface ChainedSkillHandoffPacket {
  readonly skillId: ChainedSkillId;
  readonly badgeLabelKo: string;
  readonly summaryKo: string;
  readonly promptTextKo: string;
}

const REGISTER_NAMES_KO: Readonly<Record<KoreanSpeechRegister, string>> = {
  haera: "해라체(칼럼·에세이)",
  haeyo: "해요체(실무·뉴스레터)",
  hapsyo: "합쇼체(임원·공식 보고)",
};

export function buildFreshIdeasSkillHandoffPackets(params: {
  readonly sourceTitle: string;
  readonly targetPersonaKo: string;
  readonly lens: FreshIdeaLensCardV2;
  readonly channelId: TargetChannelId;
  readonly register: KoreanSpeechRegister;
  readonly preservedUrls?: readonly string[];
  readonly deidentify?: boolean;
}): readonly ChainedSkillHandoffPacket[] {
  const {
    sourceTitle,
    targetPersonaKo,
    lens,
    channelId,
    register,
    preservedUrls = [],
    deidentify = false,
  } = params;

  const fmt = (text: string) => (deidentify ? deidentifyInternalDraftText(text) : text);
  const safeTitle = fmt(sourceTitle);
  const safePersona = fmt(targetPersonaKo);
  const safeHeadline = fmt(lens.headlineKo);
  const safeAngle = fmt(lens.angleKo);
  const registerLabel = REGISTER_NAMES_KO[register];
  const urlFooter =
    preservedUrls.length > 0 ? `\n- 보존 출처 URL: ${preservedUrls.join(", ")}` : "";

  const voicePacket: ChainedSkillHandoffPacket = Object.freeze({
    skillId: "match-my-writing-style",
    badgeLabelKo: "내 문체 보정 프롬프트",
    summaryKo: `${channelId} 채널 호흡과 ${registerLabel} 기준으로 내 기존 원고 문체를 입혀요.`,
    promptTextKo: [
      "@match-my-writing-style 다음 리믹스 초안의 핵심 주장과 수치는 그대로 유지하고 내 평소 문체 호흡으로 다듬어 주세요.",
      `- 원문 기준: ${safeTitle}`,
      `- 선택 렌즈: ${lens.indexTag} · ${lens.labelKo}`,
      `- 핵심 헤드라인: ${safeHeadline}`,
      `- 전개 각도: ${safeAngle}`,
      `- 목표 채널 및 어조: ${channelId} · ${registerLabel} · 독자(${safePersona})${urlFooter}`,
    ].join("\n"),
  });

  const perspectivesPacket: ChainedSkillHandoffPacket = Object.freeze({
    skillId: "get-more-perspectives",
    badgeLabelKo: "5인 자문단 반론 검증",
    summaryKo: "Operator·Skeptic·Customer·Finance·Visionary 5개 관점으로 이 각도의 허점을 사전 검증해요.",
    promptTextKo: [
      "@get-more-perspectives 아래 리믹스 기획안을 발행하기 전에 5인 자문단(Operator, Skeptic, Customer, Finance, Visionary) 관점으로 스트레스 테스트해 주세요.",
      `- 검토 안건: [${safeTitle}] 기반 ${lens.indexTag} ${lens.labelKo} 기획`,
      `- 핵심 주장: ${safeHeadline}`,
      `- 논거 및 경계: ${safeAngle}${lens.falsifiableBoundaryKo ? ` / 반증 경계: ${fmt(lens.falsifiableBoundaryKo)}` : ""}`,
      `- 타깃 독자: ${safePersona}${urlFooter}`,
    ].join("\n"),
  });

  const meetingPacket: ChainedSkillHandoffPacket = Object.freeze({
    skillId: "prep-for-meetings",
    badgeLabelKo: "30초 회의 브리프 전환",
    summaryKo: "핵심 쟁점 1줄과 의사결정 질문 2건으로 팀 주간 회의 아젠다를 즉시 구성해요.",
    promptTextKo: [
      "@prep-for-meetings 다음 리믹스 안건을 팀 주간 검수·기획 회의용 30초 브리프(Must Do · Must Know · Watch Out)로 변환해 주세요.",
      `- 회의 안건명: ${safeTitle} — ${lens.labelKo} 기준선 합의`,
      `- 핵심 쟁점 1줄: ${safeHeadline}`,
      `- 의사결정 질문 1: ${safeAngle}`,
      `- 의사결정 질문 2: 이번 주 파일럿 1건에 우선 적용할 담당자와 완료 기준(Done) 확정${urlFooter}`,
    ].join("\n"),
  });

  const energyPacket: ChainedSkillHandoffPacket = Object.freeze({
    skillId: "focus-my-energy",
    badgeLabelKo: "에너지 맞춤 실행 배정",
    summaryKo: `소요시간(${lens.effortTagKo})과 인지 부하에 맞춰 오늘 바로 끝낼 첫 1단계를 골라 줘요.`,
    promptTextKo: [
      "@focus-my-energy 아래 콘텐츠·기획 제작 작업을 인지 부하별로 쪼개고 현재 에너지 상태에 맞는 첫 30분 액션을 추천해 주세요.",
      `- 대상 작업: ${safeTitle} (${lens.indexTag} · ${lens.labelKo})`,
      `- 예상 소요시간 태그: ${lens.effortTagKo}`,
      `- 단문 시드(저에너지용): ${safeHeadline}`,
      `- 심층 원고 전개(집중 시간대용): ${safeAngle}${urlFooter}`,
    ].join("\n"),
  });

  return Object.freeze([voicePacket, perspectivesPacket, meetingPacket, energyPacket]);
}
