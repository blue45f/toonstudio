/**
 * 구인 광장 공용 타입. 화면·데이터·지도 코드가 모두 이 이름을 쓴다.
 * 화면 말은 '자리에 넣기'지만 함수·필드 이름은 assign 으로 통일한다.
 */

import type { EcosystemStreamEvent } from "@/platform/use-studio-ecosystem-stream";

import type { ExtendedWebtoonRoleCode, RoleGuildCategory } from "../mmorpg-plaza-matching";
import type { WebtoonGenreTag, WebtoonProductionTool } from "../webtoon-assistant-outsourcing-model";

export type { ExtendedWebtoonRoleCode, RoleGuildCategory, WebtoonGenreTag, WebtoonProductionTool };

/** 바닥 칸 = 직군 분야. */
export type PlazaZoneId = RoleGuildCategory;

/** server: 서버 값 · example: 예시(클라 카탈로그 또는 서버 시드) · local: 이 기기에만 있는 값(손님 초안·보내는 중). */
export type Provenance = "server" | "example" | "local";

/**
 * 쓰기 동기화 상태.
 * slow = 12초가 지나도 응답이 없어 표시만 '응답을 기다리는 중'으로 바꾼 상태. 요청은 끝까지 기다리고 다시 보내기를 주지 않는다.
 * failed = 요청이 실제로 거절됐을 때만(오프라인·4xx·5xx·요청 자체의 시간 초과).
 */
export type SyncState = "synced" | "pending" | "slow" | "failed";

export type PlazaAvailability = "now" | "with-notice" | "on-deadline";
export type Freshness = "fresh" | "recent";

/** 가상 스튜디오 전신 캐릭터 아바타 직군 프리셋(8종). */
export type PlazaAvatarArchetypeId =
  | "line-artist"
  | "cgi-director"
  | "colorist"
  | "chief-pd"
  | "story-writer"
  | "action-mocap"
  | "sound-letterer"
  | "cat-mascot";

/** 가상 스튜디오 광장 배경 테마(6종). */
export type PlazaStageThemeId =
  | "creator-plaza"
  | "seoul-editorial"
  | "cyber-neon"
  | "hanok-atelier"
  | "romance-conservatory"
  | "sunset-rooftop";

export type PlazaVisualMode = "studio" | "blueprint";
export type PlazaLightingId = "daylight" | "golden" | "night";
export type PlazaFacing = "down" | "left" | "right" | "up";

/** 광장 아바타 감정 표현·특수효과(6종). */
export type PlazaEmoteId =
  | "sparkle-focus"
  | "ink-slash"
  | "coffee-cheers"
  | "heart-synergy"
  | "victory-jump"
  | "pd-stamp";

/** 광장 바닥 상호작용 명소(4곳). */
export type PlazaLandmarkId =
  | "inspiration-fountain"
  | "campfire-coffee"
  | "fortune-capsule"
  | "interview-conservatory";

export interface PlazaTrust {
  readonly handoffs: number;
  readonly onTimePct: number;
  readonly cleanPassPct: number;
}

export interface PlazaPerson {
  readonly id: string;
  readonly provenance: "server" | "example";
  readonly name: string;
  readonly roleCode: ExtendedWebtoonRoleCode;
  readonly zone: PlazaZoneId;
  readonly availability: PlazaAvailability;
  readonly freshness: Freshness;
  readonly updatedAtMs: number;
  readonly tools: readonly WebtoonProductionTool[];
  readonly cutRateKrw: number | undefined;
  /** 서버 사람은 늘 undefined(지어내지 않는다). */
  readonly genres: readonly WebtoonGenreTag[] | undefined;
  readonly secondaryRoleCodes: readonly ExtendedWebtoonRoleCode[];
  readonly utcOffsetHours: number | undefined;
  readonly trust: PlazaTrust | undefined;
  readonly avatarArchetype?: PlazaAvatarArchetypeId;
  readonly headline?: string;
  readonly emoteId?: PlazaEmoteId;
  readonly floorX?: number;
  readonly floorY?: number;
  readonly facing?: PlazaFacing;
}

export interface PlazaSlot {
  readonly slotId: string;
  readonly roleCode: ExtendedWebtoonRoleCode;
  readonly requiredCount: number;
  readonly filledIds: readonly string[];
  readonly budgetPerCutKrw: number;
  readonly urgent: boolean;
}

export type PlazaWriteError = "slot-full" | "not-found" | "rejected" | "server" | "offline" | "timeout"; // timeout = 요청 자체(75s)

export interface PlazaPost {
  readonly postId: string;
  readonly provenance: Provenance;
  readonly sync: SyncState;
  /** 이 기기에서 올린 모집(서버에 소유자가 없다). */
  readonly mine: boolean;
  readonly title: string;
  /** 서버 기본값("독립 스튜디오")이면 null. */
  readonly studioName: string | null;
  /** 이 기기 기록(myPosts)에 저장된 장르만. 서버가 준 장르는 쓰지 않는다. 예시 모집은 예시 값. */
  readonly genre: WebtoonGenreTag | null;
  readonly slots: readonly PlazaSlot[];
  /** 정식 구인·의뢰 게시판(`/collaborate/:id`)과 함께 등록된 경우 연결된 공고 ID. */
  readonly collaborationPostId?: string;
  readonly error?: PlazaWriteError;
}

/** 이 기기에서 올린 모집 기록 — `localStorage["toonstudio.plaza.myPosts"]`의 원소. */
export interface PlazaMyPostRecord {
  readonly partyId: string;
  readonly genre: WebtoonGenreTag | null;
  readonly hidden: boolean;
  readonly collaborationPostId?: string;
}

export type PlazaLiveness = "loading" | "live" | "polling" | "stale" | "offline" | "down";

export type FitLevel = "fits" | "partly" | "no" | "unknown";
export type FitAxis = "role" | "genre" | "tools" | "budget";
export type FitReasonCode =
  | "role.same"
  | "role.guild"
  | "role.other"
  | "genre.match"
  | "genre.unknown"
  | "genre.other"
  | "tools.all"
  | "tools.some"
  | "tools.none"
  | "budget.ok"
  | "budget.over-small"
  | "budget.over"
  | "budget.unknown";

/** 자리에 넣을 수 없는 이유(판정 순서도 이 순서). */
export type PlazaAssignBlocker = "example" | "not-mine" | "deadline" | "full" | "no-slot";

export interface PlazaFitReason {
  readonly code: FitReasonCode;
  readonly amount?: number;
}

export interface PlazaFit {
  readonly role: FitLevel;
  readonly genre: FitLevel;
  readonly tools: FitLevel;
  readonly budget: FitLevel;
  /** 이름은 타입 호환으로 유지. 뜻은 '자리에 넣을 수 있음'. */
  readonly invitable: boolean;
  readonly blocker?: PlazaAssignBlocker;
  readonly worst?: { readonly axis: FitAxis; readonly code: FitReasonCode; readonly amount?: number };
  readonly reasons: readonly PlazaFitReason[];
  /** 화면에 쓰지 않는 정렬 값. 클수록 잘 맞는다. */
  readonly rank: number;
}

/** 이름은 타입 호환으로 유지. 뜻은 '자리에 넣기 가능 여부'. */
export type InviteGate =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: PlazaAssignBlocker | "guest" | "offline" };

export interface PlazaActor {
  readonly userId: string | null;
  readonly displayName: string | null;
}

export interface PlazaSelf {
  readonly visible: boolean;
  readonly roleCode: ExtendedWebtoonRoleCode | null;
  readonly availability: PlazaAvailability | null;
  readonly tools: readonly WebtoonProductionTool[];
  readonly cutRateKrw: number | undefined;
}

export type PaneTab = "posts" | "people" | "talk";
export type PostView = "list" | "detail" | "compose";
export type PostFilter = "all" | "mine";
export type PlazaSheet = "presence" | "class";
export type ProgressStep = 1 | 2 | 3 | 4 | 5;

/** 화면의 유일한 주황 채움 단추. 근접·칸 카드 단추는 후보가 아니다. */
export type PlazaPrimaryId =
  | "post-open"
  | "post-submit"
  | "presence-submit"
  | "talk-send"
  | "assign-confirm"
  | `step-${ProgressStep}`;

export interface PlazaPostOpeningInput {
  readonly title: string;
  readonly roleCode: ExtendedWebtoonRoleCode;
  readonly genre: WebtoonGenreTag | null;
  readonly budgetPerCutKrw: number;
  readonly urgent: boolean;
  readonly collaborationPostId?: string;
}

export interface PlazaSelfInput {
  readonly roleCode: ExtendedWebtoonRoleCode;
  readonly availability: PlazaAvailability;
  readonly tools: readonly WebtoonProductionTool[];
  readonly cutRateKrw: number;
}

export interface PlazaAssignedToMe {
  readonly postId: string;
  readonly slotId: string;
}

export interface PlazaData {
  readonly people: readonly PlazaPerson[];
  readonly posts: readonly PlazaPost[];
  readonly liveness: PlazaLiveness;
  readonly asOfMs: number | null;
  readonly hiddenStaleCount: number;
  readonly self: PlazaSelf;
  readonly actor: PlazaActor;
  /** plaza.* 사건만. */
  readonly streamEvents: readonly EcosystemStreamEvent[];
  readonly reload: () => void;
  readonly postOpening: (input: PlazaPostOpeningInput) => Promise<void>;
  readonly retryPost: (postId: string) => Promise<void>;
  readonly discardPost: (postId: string) => void;
  /** 이 기기 목록에서만 숨긴다. 서버 삭제가 아니다. */
  readonly hidePost: (postId: string) => void;
  /** 내 모집 · 확인 줄 [넣기] 뒤에만. 실패하면 PlazaWriteError를 담아 throw. */
  readonly assign: (postId: string, slotId: string, personId: string) => Promise<{ handoffReviewPath?: string }>;
  /** plaza.slot_assigned 의 avatarId 가 내 userId 인 자리. */
  readonly assignedToMe: readonly PlazaAssignedToMe[];
  readonly setSelf: (next: PlazaSelfInput) => Promise<void>;
  readonly leavePlaza: () => void;
}
