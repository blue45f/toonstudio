/**
 * 서버 레코드 → 광장 화면 타입. 모르는 값은 지어내지 않는다(장르·시간대·보조 직군은 비워 둔다).
 * 사람: 알 수 없는 직군은 그 사람을 버리고, 도구 목록에 없는 문자열은 그 도구만 버린다.
 * 모집: 시드 모집은 버리고(예시는 예시 모드에서 따로 넣는다), 서버 장르는 쓰지 않는다.
 */

import type { PlazaPresenceItem, PlazaTrustBadgeView } from "@/platform/studio-ecosystem-client";

import { DETAILED_WEBTOON_ROLES } from "../mmorpg-plaza-matching";

import { TOOL_ORDER } from "./plaza-copy";
import { zoneOfRole } from "./plaza-guild-icons";
import { isExamplePersonId, isExampleTrustRecord, isSeedPartyId, studioNameOrNull } from "./plaza-provenance";
import type {
  ExtendedWebtoonRoleCode,
  PlazaAvatarArchetypeId,
  PlazaAvailability,
  PlazaEmoteId,
  PlazaFacing,
  PlazaMyPostRecord,
  PlazaPerson,
  PlazaPost,
  PlazaSlot,
  PlazaTrust,
  WebtoonProductionTool,
} from "./plaza-types";

export const FRESH_MS = 10 * 60_000;
export const STALE_MS = 30 * 60_000;

const ROLE_CODES: ReadonlySet<string> = new Set(DETAILED_WEBTOON_ROLES.map((role) => role.code));
const TOOLS: ReadonlySet<string> = new Set(TOOL_ORDER);
const ARCHETYPES: ReadonlySet<string> = new Set([
  "line-artist",
  "cgi-director",
  "colorist",
  "chief-pd",
  "story-writer",
  "action-mocap",
  "sound-letterer",
  "cat-mascot",
]);
const EMOTES: ReadonlySet<string> = new Set([
  "sparkle-focus",
  "ink-slash",
  "coffee-cheers",
  "heart-synergy",
  "victory-jump",
  "pd-stamp",
]);
const FACINGS: ReadonlySet<string> = new Set(["down", "left", "right", "up"]);

export function isRoleCode(value: unknown): value is ExtendedWebtoonRoleCode {
  return typeof value === "string" && ROLE_CODES.has(value);
}

export function isProductionTool(value: unknown): value is WebtoonProductionTool {
  return typeof value === "string" && TOOLS.has(value);
}

const AVAILABILITY: Readonly<Record<PlazaPresenceItem["availability"], PlazaAvailability>> = {
  "urgent-sub-ready": "now",
  "online-ready": "with-notice",
  busy: "on-deadline",
};

const SERVER_AVAILABILITY: Readonly<Record<PlazaAvailability, PlazaPresenceItem["availability"]>> = {
  now: "urgent-sub-ready",
  "with-notice": "online-ready",
  "on-deadline": "busy",
};

export function toServerAvailability(availability: PlazaAvailability): PlazaPresenceItem["availability"] {
  return SERVER_AVAILABILITY[availability];
}

export interface AdaptedPresence {
  readonly people: readonly PlazaPerson[];
  /** 30분 넘게 소식이 없어 뺀 사람 수. */
  readonly hiddenStaleCount: number;
}

/** 서버 사람 목록. 내 userId와 예시 카탈로그 ID는 뺀다(나는 걷는 나로, 예시는 예시 모드에서). */
export function adaptPresence(
  items: readonly PlazaPresenceItem[],
  options: { readonly nowMs: number; readonly selfUserId: string | null },
): AdaptedPresence {
  const people: PlazaPerson[] = [];
  let hiddenStaleCount = 0;
  for (const item of items) {
    if (!item || typeof item.userId !== "string" || item.userId.length === 0) continue;
    if (item.userId === options.selfUserId || isExamplePersonId(item.userId)) continue;
    if (!isRoleCode(item.roleCode)) continue;
    const availability = AVAILABILITY[item.availability];
    if (!availability) continue;
    const updatedAtMs = Date.parse(item.updatedAt);
    const age = options.nowMs - updatedAtMs;
    if (!Number.isFinite(updatedAtMs) || age > STALE_MS) {
      hiddenStaleCount += 1;
      continue;
    }
    const tools = Array.isArray(item.tools) ? item.tools.filter(isProductionTool) : [];
    const rate = typeof item.cutRateKrw === "number" && Number.isFinite(item.cutRateKrw) && item.cutRateKrw > 0 ? item.cutRateKrw : undefined;
    const avatarArchetype = typeof item.avatarArchetype === "string" && ARCHETYPES.has(item.avatarArchetype)
      ? (item.avatarArchetype as PlazaAvatarArchetypeId)
      : undefined;
    const headline = typeof item.headline === "string" && item.headline.trim().length > 0 ? item.headline.trim() : undefined;
    const emoteId = typeof item.emoteId === "string" && EMOTES.has(item.emoteId) ? (item.emoteId as PlazaEmoteId) : undefined;
    const floorX = typeof item.floorX === "number" && Number.isFinite(item.floorX) ? item.floorX : undefined;
    const floorY = typeof item.floorY === "number" && Number.isFinite(item.floorY) ? item.floorY : undefined;
    const facing = typeof item.facing === "string" && FACINGS.has(item.facing) ? (item.facing as PlazaFacing) : undefined;
    people.push({
      id: item.userId,
      provenance: "server",
      name: typeof item.nickname === "string" ? item.nickname.trim() : "",
      roleCode: item.roleCode,
      zone: zoneOfRole(item.roleCode),
      availability,
      freshness: age <= FRESH_MS ? "fresh" : "recent",
      updatedAtMs,
      tools: [...new Set(tools)],
      cutRateKrw: rate,
      genres: undefined,
      secondaryRoleCodes: [],
      utcOffsetHours: undefined,
      trust: undefined,
      ...(avatarArchetype ? { avatarArchetype } : {}),
      ...(headline ? { headline } : {}),
      ...(emoteId ? { emoteId } : {}),
      ...(floorX !== undefined ? { floorX } : {}),
      ...(floorY !== undefined ? { floorY } : {}),
      ...(facing ? { facing } : {}),
    });
  }
  return { people, hiddenStaleCount };
}

/**
 * 신뢰 기록 → userId 키 지도. 기록의 키는 `avatarId`이고, 사람의 `userId`와 같을 때만 그 사람에게 붙는다
 * (서버 계약상 둘이 같은 값이라는 가정 — 다르면 붙지 않고 줄도 그리지 않는다). 시드·예시 기록과 인계 0회는 뺀다.
 */
export function adaptTrust(items: readonly PlazaTrustBadgeView[]): ReadonlyMap<string, PlazaTrust> {
  const map = new Map<string, PlazaTrust>();
  for (const item of items) {
    if (!item || typeof item.avatarId !== "string" || typeof item.nickname !== "string") continue;
    if (isExampleTrustRecord(item)) continue;
    const handoffs = Math.trunc(item.verifiedHandoffCount);
    if (!Number.isFinite(handoffs) || handoffs <= 0) continue;
    map.set(item.avatarId, {
      handoffs,
      onTimePct: Math.round(item.onTimeDeliveryRatePct),
      cleanPassPct: Math.round(item.cleanPassRatePct),
    });
  }
  return map;
}

export function attachTrust(people: readonly PlazaPerson[], trust: ReadonlyMap<string, PlazaTrust>): readonly PlazaPerson[] {
  if (trust.size === 0) return people;
  return people.map((person) => {
    const record = person.provenance === "server" ? trust.get(person.id) : undefined;
    return record ? { ...person, trust: record } : person;
  });
}

function adaptSlot(raw: unknown): PlazaSlot | null {
  if (!raw || typeof raw !== "object") return null;
  const slot = raw as Record<string, unknown>;
  if (typeof slot.slotId !== "string" || !isRoleCode(slot.roleCode)) return null;
  const required = typeof slot.requiredCount === "number" && slot.requiredCount > 0 ? Math.trunc(slot.requiredCount) : 1;
  const filled = Array.isArray(slot.filledAvatarIds) ? slot.filledAvatarIds.filter((id): id is string => typeof id === "string") : [];
  const budget = typeof slot.budgetPerCutKrw === "number" && Number.isFinite(slot.budgetPerCutKrw) ? slot.budgetPerCutKrw : 0;
  return { slotId: slot.slotId, roleCode: slot.roleCode, requiredCount: required, filledIds: filled, budgetPerCutKrw: budget, urgent: slot.urgent === true };
}

/** 서버 모집 목록. 시드·숨긴 모집과 모양이 틀린 레코드는 버린다. 순서는 서버가 준 순서. */
export function adaptParties(raw: readonly unknown[], myPosts: readonly PlazaMyPostRecord[]): readonly PlazaPost[] {
  const mine = new Map(myPosts.map((rec) => [rec.partyId, rec]));
  const posts: PlazaPost[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const party = item as Record<string, unknown>;
    if (typeof party.partyId !== "string" || typeof party.title !== "string") continue;
    if (isSeedPartyId(party.partyId)) continue;
    const record = mine.get(party.partyId);
    if (record?.hidden) continue;
    const slots = Array.isArray(party.slots) ? party.slots.map(adaptSlot).filter((s): s is PlazaSlot => s !== null) : [];
    if (slots.length === 0) continue;
    const collabId =
      typeof party.collaborationPostId === "string" && party.collaborationPostId.trim().length > 0
        ? party.collaborationPostId.trim()
        : record?.collaborationPostId;
    posts.push({
      postId: party.partyId,
      provenance: "server",
      sync: "synced",
      mine: record !== undefined,
      title: party.title,
      studioName: studioNameOrNull(typeof party.studioName === "string" ? party.studioName : null),
      genre: record?.genre ?? null,
      slots,
      ...(collabId ? { collaborationPostId: collabId } : {}),
    });
  }
  return posts;
}
