/**
 * 광장 데이터의 출처 판정. 서버가 준 값이라도 시드(데모용으로 미리 넣어 둔 값)는 예시로 돌리고,
 * 서버가 빈 값을 조용히 채운 기본값은 사실로 쓰지 않는다. 기본값 목록은 이 파일 한곳에서만 관리한다.
 */

import { GLOBAL_PLAZA_SAMPLE_AVATARS } from "../plaza-global-sourcing-catalog";

/** 서버가 빈 값을 채울 때 쓰는 값. 서버 코드(studio-ecosystem.service · plaza-handoff-ops.service)와 같아야 한다. */
export const SERVER_DEFAULTS = Object.freeze({
  /** 모집: 스튜디오 이름이 비면. 화면에 그리지 않는다. */
  partyStudioName: "독립 스튜디오",
  /** 모집: 장르가 비면. 서버 장르는 아예 쓰지 않는다(실제 선택과 가를 수 없다). */
  partyGenre: "modern-fantasy",
  /** 모집: 제목 최소 글자 수, 컷당 금액 최소. 폼이 먼저 막는다. */
  partyTitleMinLength: 2,
  partyMinBudgetKrw: 5000,
  /** 내 상태: 이름이 비면. 남이 실제로 쓴 이름일 수 있어 그대로 보이되 예시로 돌리지 않는다. */
  presenceNickname: "익명 어시스턴트",
  /** 내 상태: 도구가 비면 이 하나, 5개 넘으면 자른다. 금액이 0이면 15,000, 최소 5,000. */
  presenceTools: Object.freeze(["clip-studio-ex"]) as readonly string[],
  presenceMaxTools: 5,
  presenceCutRateKrw: 15000,
  presenceMinCutRateKrw: 5000,
  /** 대화: 발신자·역할이 비면. 화면에서는 "이름 없음"으로. */
  messageSenderName: "광장 창작자",
  messageRoleLabel: "어시스턴트·작가",
  /** 수업: 서버 시드 반. 목록에 그리지 않는다. */
  classroomSeedId: "acad-seed-01",
  /** 시작 묶음: 저장된 적 없는 모집에도 서버가 만들어 주는 묶음의 제목. */
  starterKitTitles: Object.freeze(["공유 검수 파티 기본 인계 팩", "작품 스타일시트 인계 팩"]) as readonly string[],
  starterKitSeedPartyId: "party-gate-01",
});

/** 서버가 처음부터 넣어 둔 시드 ID. 서버가 줘도 예시로 돌린다. */
export const SERVER_SEED_IDS = Object.freeze({
  parties: Object.freeze(["party-gate-01"]) as readonly string[],
  messages: Object.freeze(["plaza-msg-seed-1", "plaza-msg-seed-2"]) as readonly string[],
  trust: Object.freeze(["av-1", "av-2", "av-3"]) as readonly string[],
});

const EXAMPLE_PERSON_IDS: ReadonlySet<string> = new Set(GLOBAL_PLAZA_SAMPLE_AVATARS.map((avatar) => avatar.id));
const EXAMPLE_PERSON_NAMES: ReadonlySet<string> = new Set(GLOBAL_PLAZA_SAMPLE_AVATARS.map((avatar) => avatar.nickname));

export function isSeedPartyId(partyId: string): boolean {
  return SERVER_SEED_IDS.parties.includes(partyId);
}

export function isSeedMessageId(messageId: string): boolean {
  return SERVER_SEED_IDS.messages.includes(messageId);
}

/** 클라 예시 카탈로그의 사람 ID. */
export function isExamplePersonId(id: string): boolean {
  return EXAMPLE_PERSON_IDS.has(id);
}

/** 신뢰 기록이 예시인지: 서버 시드 ID, 카탈로그 ID, 또는 이름이 카탈로그 예시와 같은 기록. */
export function isExampleTrustRecord(record: { readonly avatarId: string; readonly nickname: string }): boolean {
  return (
    SERVER_SEED_IDS.trust.includes(record.avatarId)
    || EXAMPLE_PERSON_IDS.has(record.avatarId)
    || EXAMPLE_PERSON_NAMES.has(record.nickname.trim())
  );
}

/** 모집 스튜디오 이름: 서버 기본값이거나 비면 null(그리지 않는다). */
export function studioNameOrNull(name: string | null | undefined): string | null {
  const clean = (name ?? "").trim();
  if (!clean || clean === SERVER_DEFAULTS.partyStudioName) return null;
  return clean;
}

/** 메시지 발신자 이름: 서버 기본값이거나 비면 null(화면은 "이름 없음"). */
export function messageSenderOrNull(name: string | null | undefined): string | null {
  const clean = (name ?? "").trim();
  if (!clean || clean === SERVER_DEFAULTS.messageSenderName) return null;
  return clean;
}

/** 메시지 역할: 서버 기본값이거나 비면 null. */
export function messageRoleOrNull(label: string | null | undefined): string | null {
  const clean = (label ?? "").trim();
  if (!clean || clean === SERVER_DEFAULTS.messageRoleLabel) return null;
  return clean;
}

export function isSeedClassroomId(id: string): boolean {
  return id === SERVER_DEFAULTS.classroomSeedId;
}

/**
 * 서버가 저장된 적 없는 모집에 만들어 준 기본 시작 묶음인지. true면 화면은 "아직 저장하지 않았어요".
 */
export function isServerDefaultStarterKit(kit: { readonly partyId?: string | null; readonly workTitle?: string | null }): boolean {
  if (kit.partyId === SERVER_DEFAULTS.starterKitSeedPartyId) return true;
  const title = (kit.workTitle ?? "").trim();
  return SERVER_DEFAULTS.starterKitTitles.includes(title);
}
