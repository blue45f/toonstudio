/**
 * my-space-daily-pulse.ts — `/my` 내 공간 "내 기록" 목록의 순수 모델.
 *
 * 가짜 통계 없이 실제 브라우저/계정 상태(`useApp` 읽기·평가·컬렉션 카운트,
 * `creator-continuity` 최근 목적지, 세션 상태, 현재 역할 필터)만을 입력받아
 * 다음 행동 하나, 읽기·창작·계정 세 영역의 사실 요약, 먼저 볼 바로가기 묶음 추천을 계산한다.
 *
 * 다음 행동이 위쪽 "이어서 하기" 카드와 같은 곳으로 가면(`duplicatesContinueCard`) 화면은
 * 그 행동을 다시 그리지 않는다 — 같은 뜻의 두 번째 진입을 만들지 않기 위해서다.
 */

import type {
  CreatorDestinationId,
  CreatorRecentDestination,
} from "@/shared/lib/creator-continuity";

export type MySpacePulseRole = "reader" | "creator" | "account";
export type MySpacePulseCategory = "all" | MySpacePulseRole;
export type MySpaceTopActionKind =
  | "resume-studio"
  | "revisit-recent"
  | "check-library"
  | "start-sample";

export interface MySpaceDailyPulseInput {
  readonly hydrated: boolean;
  readonly readsCount: number;
  readonly ratingsCount: number;
  readonly collectionsCount: number;
  readonly recentEntries: readonly CreatorRecentDestination[];
  readonly sessionStatus: string;
  readonly activeCategory: string;
}

export interface MySpaceTopAction {
  readonly kind: MySpaceTopActionKind;
  readonly href: string;
  /** 위쪽 이어서 하기 카드(최근 방문 이어가기·빈 상태의 샘플)와 같은 목적지면 참. */
  readonly duplicatesContinueCard: boolean;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly detailKo: string;
  readonly detailEn: string;
  readonly ctaKo: string;
  readonly ctaEn: string;
}

export interface MySpaceDomainPulse {
  readonly role: MySpacePulseRole;
  readonly areaLabelKo: string;
  readonly areaLabelEn: string;
  readonly modeLabelKo: string;
  readonly modeLabelEn: string;
  readonly count: number;
  readonly hasActivity: boolean;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly hintKo: string;
  readonly hintEn: string;
  readonly isRecommended: boolean;
  readonly isActiveFilter: boolean;
}

export interface MySpaceDailyPulseModel {
  readonly hydrated: boolean;
  readonly topAction: MySpaceTopAction;
  readonly recommendedRole: MySpacePulseRole;
  readonly recommendedReasonKo: string;
  readonly recommendedReasonEn: string;
  readonly domains: readonly [MySpaceDomainPulse, MySpaceDomainPulse, MySpaceDomainPulse];
  readonly totalObservedSignals: number;
}

const CREATOR_DESTINATION_IDS: ReadonlySet<CreatorDestinationId> = new Set([
  "studio",
  "comic",
  "shaper",
  "market",
  "daily",
  "research",
  "reference-atlas",
  "opportunities",
  "gallery",
]);

const READER_DESTINATION_IDS: ReadonlySet<CreatorDestinationId> = new Set([
  "explore",
  "ranking",
  "calendar",
  "community",
]);

function clampNonNegativeInt(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

function pluralEn(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

function countEn(count: number, one: string, many: string): string {
  return `${count} ${pluralEn(count, one, many)}`;
}

function isValidRecentEntry(entry: CreatorRecentDestination | undefined): entry is CreatorRecentDestination {
  return Boolean(entry && typeof entry.href === "string" && entry.href.trim().startsWith("/"));
}

export function buildMySpaceDailyPulse(input: MySpaceDailyPulseInput): MySpaceDailyPulseModel {
  const readsCount = input.hydrated ? clampNonNegativeInt(input.readsCount) : 0;
  const ratingsCount = input.hydrated ? clampNonNegativeInt(input.ratingsCount) : 0;
  const collectionsCount = input.hydrated ? clampNonNegativeInt(input.collectionsCount) : 0;
  const readerRecordTotal = readsCount + ratingsCount + collectionsCount;

  const validRecent = input.recentEntries.filter(isValidRecentEntry);
  const recentStudio = validRecent.find((entry) => entry.id === "studio") ?? null;
  const latestRecent = validRecent[0] ?? null;

  const creatorVisits = validRecent.filter((entry) => CREATOR_DESTINATION_IDS.has(entry.id));
  const readerVisits = validRecent.filter((entry) => READER_DESTINATION_IDS.has(entry.id));
  const creatorCount = creatorVisits.length;
  const isAuthenticated = input.sessionStatus === "authenticated";
  const isAuthLoading = input.sessionStatus === "loading";
  const accountCount = isAuthenticated ? 1 : 0;

  // 다음 행동 — 실제 스튜디오 방문 → 기타 최근 방문 → 서재 기록 → 첫 10분 샘플 순.
  // 위쪽 이어서 하기 카드는 최근 방문이 있으면 그 방문을, 없으면 빈 상태(만들기·가져오기·샘플)를
  // 보여 준다. 그래서 서재 확인만 카드와 다른 목적지다.
  let topAction: MySpaceTopAction;
  if (recentStudio) {
    topAction = {
      kind: "resume-studio",
      href: recentStudio.href,
      duplicatesContinueCard: true,
      titleKo: "최근에 연 스튜디오 작업이 이 브라우저에 남아 있어요",
      titleEn: "Your latest Studio work is saved in this browser",
      detailKo:
        creatorCount > 1
          ? `최근 연 창작 화면 ${creatorCount}곳 가운데 스튜디오 작업 위치가 남아 있어요.`
          : "마지막으로 작업하던 스튜디오 위치로 돌아가요.",
      detailEn:
        creatorCount > 1
          ? `Your Studio spot is saved among ${creatorCount} recent creator screens.`
          : "Go back to where you last worked in Studio.",
      ctaKo: "스튜디오 열기",
      ctaEn: "Open Studio",
    };
  } else if (latestRecent) {
    topAction = {
      kind: "revisit-recent",
      href: latestRecent.href,
      duplicatesContinueCard: true,
      titleKo: "직전에 보던 화면이 남아 있어요",
      titleEn: "The screen you visited last is saved",
      detailKo: `최근에 연 화면 ${validRecent.length}곳 가운데 가장 최근 화면으로 이어져요.`,
      detailEn: `Opens the latest of your ${validRecent.length} recent ${pluralEn(validRecent.length, "screen", "screens")}.`,
      ctaKo: "최근 화면 열기",
      ctaEn: "Open recent screen",
    };
  } else if (readerRecordTotal > 0) {
    topAction = {
      kind: "check-library",
      href: "/library",
      duplicatesContinueCard: false,
      titleKo: "읽던 작품과 서재 기록이 이 브라우저에 있어요",
      titleEn: "Your reading and library records are in this browser",
      detailKo: `읽기 ${readsCount}건, 평가 ${ratingsCount}건, 컬렉션 ${collectionsCount}건이 저장돼 있어요.`,
      detailEn: `${countEn(readsCount, "read", "reads")} · ${countEn(ratingsCount, "rating", "ratings")} · ${countEn(collectionsCount, "collection", "collections")} saved.`,
      ctaKo: "서재 열기",
      ctaEn: "Open library",
    };
  } else {
    topAction = {
      kind: "start-sample",
      href: "/production/projects/sample-project/overview",
      duplicatesContinueCard: true,
      titleKo: "아직 작업 기록이 없어요. 10분 샘플로 흐름을 익혀 보세요",
      titleEn: "No saved activity yet. Try the 10-minute sample project first",
      detailKo: "실제 원고와 분리된 샘플 프로젝트에서 콘티와 캔버스, 발행 흐름을 가볍게 체험할 수 있어요.",
      detailEn: "Explore storyboard, canvas, and publishing in an isolated sample workspace.",
      ctaKo: "샘플 열기",
      ctaEn: "Open the sample",
    };
  }

  // 먼저 볼 바로가기 묶음 추천 — 실제 기록 순서대로 정한다.
  let recommendedRole: MySpacePulseRole;
  let recommendedReasonKo: string;
  let recommendedReasonEn: string;

  if (recentStudio || (creatorCount > 0 && creatorCount >= readerVisits.length)) {
    recommendedRole = "creator";
    recommendedReasonKo = "최근에 창작 화면을 열어서 창작 바로가기를 권해요.";
    recommendedReasonEn = "You opened creator screens recently, so we suggest the creator shortcuts.";
  } else if (readerRecordTotal > 0 || readerVisits.length > 0) {
    recommendedRole = "reader";
    recommendedReasonKo = "서재 기록이 있어서 읽기 바로가기를 권해요.";
    recommendedReasonEn = "You have library records, so we suggest the reading shortcuts.";
  } else if (isAuthenticated) {
    recommendedRole = "account";
    recommendedReasonKo = "로그인했으니 프로필과 AI 연결부터 확인해 보세요.";
    recommendedReasonEn = "You are signed in, so check your profile and AI connection first.";
  } else {
    recommendedRole = "creator";
    recommendedReasonKo = "로그인하지 않아도 바로 만들 수 있어서 창작 바로가기를 권해요.";
    recommendedReasonEn = "You can start creating without signing in, so we suggest the creator shortcuts.";
  }

  const activeCategory = input.activeCategory.trim().toLowerCase();

  const readerPulse: MySpaceDomainPulse = {
    role: "reader",
    areaLabelKo: "읽기",
    areaLabelEn: "Reading",
    modeLabelKo: "읽기",
    modeLabelEn: "Reading",
    count: readerRecordTotal,
    hasActivity: readerRecordTotal > 0,
    summaryKo: !input.hydrated
      ? "불러오는 중"
      : readerRecordTotal > 0
        ? `서재 기록 ${readerRecordTotal}건`
        : "아직 읽은 기록이 없어요",
    summaryEn: !input.hydrated
      ? "Loading"
      : readerRecordTotal > 0
        ? `${countEn(readerRecordTotal, "library record", "library records")}`
        : "No reading records yet",
    hintKo:
      readerRecordTotal > 0
        ? `읽기 ${readsCount} · 평가 ${ratingsCount} · 컬렉션 ${collectionsCount}`
        : "서재·멤버십·뉴스레터 바로가기 4곳",
    hintEn:
      readerRecordTotal > 0
        ? `${countEn(readsCount, "read", "reads")} · ${countEn(ratingsCount, "rating", "ratings")} · ${countEn(collectionsCount, "list", "lists")}`
        : "4 reading shortcuts",
    isRecommended: recommendedRole === "reader",
    isActiveFilter: activeCategory === "reader",
  };

  const creatorPulse: MySpaceDomainPulse = {
    role: "creator",
    areaLabelKo: "창작",
    areaLabelEn: "Creating",
    modeLabelKo: "창작",
    modeLabelEn: "Creating",
    count: creatorCount,
    hasActivity: creatorCount > 0,
    summaryKo: !input.hydrated
      ? "불러오는 중"
      : creatorCount > 0
        ? `최근에 연 창작 화면 ${creatorCount}곳`
        : "아직 연 창작 화면이 없어요",
    summaryEn: !input.hydrated
      ? "Loading"
      : creatorCount > 0
        ? `${countEn(creatorCount, "recent creator screen", "recent creator screens")}`
        : "No creator screens opened yet",
    hintKo: recentStudio ? "마지막 스튜디오 위치가 남아 있어요" : "작품·소재·수익 바로가기 6곳",
    hintEn: recentStudio ? "Your last Studio spot is saved" : "6 creator shortcuts",
    isRecommended: recommendedRole === "creator",
    isActiveFilter: activeCategory === "creator",
  };

  const accountPulse: MySpaceDomainPulse = {
    role: "account",
    areaLabelKo: "계정·AI",
    areaLabelEn: "Account & AI",
    modeLabelKo: "계정·AI",
    modeLabelEn: "Account & AI",
    count: accountCount,
    hasActivity: isAuthenticated,
    summaryKo: isAuthLoading
      ? "로그인 상태 확인 중"
      : isAuthenticated
        ? "로그인한 계정과 이어져 있어요"
        : "로그인 전이라 기록은 이 브라우저에만 있어요",
    summaryEn: isAuthLoading
      ? "Checking sign-in"
      : isAuthenticated
        ? "Linked to your signed-in account"
        : "Not signed in, so records stay in this browser",
    hintKo: "프로필·메시지·설정·AI 바로가기 4곳",
    hintEn: "4 account shortcuts",
    isRecommended: recommendedRole === "account",
    isActiveFilter: activeCategory === "account",
  };

  return {
    hydrated: input.hydrated,
    topAction,
    recommendedRole,
    recommendedReasonKo,
    recommendedReasonEn,
    domains: [readerPulse, creatorPulse, accountPulse],
    totalObservedSignals: readerRecordTotal + creatorCount + accountCount,
  };
}
