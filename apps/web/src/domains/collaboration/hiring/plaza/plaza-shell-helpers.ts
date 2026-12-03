/**
 * 셸이 쓰는 순수 함수: 말 걸기 초안 세 가지, 주소의 zone 읽기, 시험용 주입 값 변환.
 * 초안에는 값이 있는 조각만 붙인다(`undefined`·`0원`·빈 괄호 금지).
 */

import type { PlazaAssistantAvatar, PlazaRecruitmentParty } from "../mmorpg-plaza-matching";

import type { PlazaCopyApi } from "./plaza-copy";
import { availabilityCopyKey } from "./plaza-copy";
import { resolvePlazaZoneParam, zoneOfRole } from "./plaza-guild-icons";
import type { PlazaPerson, PlazaPost, PlazaSelf, PlazaSlot, PlazaZoneId } from "./plaza-types";

export interface PlazaDraftInput {
  /** 말을 거는 상대. 모집 자체에 거는 초안이면 null. */
  readonly person: PlazaPerson | null;
  readonly post: PlazaPost | null;
  readonly slot: PlazaSlot | null;
  readonly self: PlazaSelf;
}

type DraftCopy = Pick<PlazaCopyApi, "pc" | "krw" | "roleShort">;

/**
 * ① 구하는 쪽(내 모집) + 고른 자리 → draftSeek
 * ② 일하는 쪽(남의 모집) + 모집 있음 → draftWork
 * ③ 그 밖(고른 자리 없음) → draftHello
 */
export function buildPlazaTalkDraft(input: PlazaDraftInput, copy: DraftCopy): string {
  const { person, post, slot, self } = input;
  const name = person?.name.trim() ?? "";
  if (post && slot && post.mine && name) {
    const role = copy.roleShort(slot.roleCode);
    return slot.budgetPerCutKrw > 0
      ? copy.pc("talk.draftSeek", { name, role, amount: copy.krw(slot.budgetPerCutKrw) })
      : copy.pc("talk.draftSeekNoRate", { name, role });
  }
  if (post && !post.mine) {
    const target = slot ?? post.slots[0];
    if (target) {
      const role = copy.roleShort(target.roleCode);
      if (self.cutRateKrw !== undefined && self.cutRateKrw > 0 && self.availability) {
        return copy.pc("talk.draftWork", { role, amount: copy.krw(self.cutRateKrw), status: copy.pc(availabilityCopyKey(self.availability)) });
      }
      return copy.pc("talk.draftWorkShort", { role });
    }
  }
  return name ? copy.pc("talk.draftHello", { name }) : "";
}

/** 주소 `?zone=`(별칭·분야 id). 모르는 값·주소 없음은 null. 주소 값은 지우지 않는다. */
export function readPlazaZoneFromLocation(search: string | null | undefined): PlazaZoneId | null {
  if (!search) return null;
  return resolvePlazaZoneParam(new URLSearchParams(search).get("zone"));
}

const STATUS_TO_AVAILABILITY: Readonly<Record<PlazaAssistantAvatar["status"], PlazaPerson["availability"]>> = {
  "urgent-sub-ready": "now",
  "online-ready": "with-notice",
  "in-party": "on-deadline",
  away: "on-deadline",
};

/** 시험용 주입: 옛 모집 모양 → 서버 모집. 기본값(빈 배열)이면 아무것도 만들지 않는다. */
export function injectedPosts(parties: readonly PlazaRecruitmentParty[]): PlazaPost[] {
  return parties.map((party) => ({
    postId: party.partyId,
    provenance: "server",
    sync: "synced",
    mine: false,
    title: party.title,
    studioName: party.studioName === "독립 스튜디오" ? null : party.studioName,
    genre: null,
    slots: party.slots.map((slot) => ({
      slotId: slot.slotId,
      roleCode: slot.roleCode,
      requiredCount: slot.requiredCount,
      filledIds: slot.filledAvatarIds,
      budgetPerCutKrw: slot.budgetPerCutKrw,
      urgent: slot.urgent,
    })),
  }));
}

/** 시험용 주입: 옛 사람 모양 → 서버 사람(장르·시간대·신뢰는 지어내지 않는다). */
export function injectedPeople(avatars: readonly PlazaAssistantAvatar[], nowMs: number): PlazaPerson[] {
  return avatars.map((avatar) => ({
    id: avatar.id,
    provenance: "server",
    name: avatar.nickname,
    roleCode: avatar.roleCode,
    zone: zoneOfRole(avatar.roleCode),
    availability: STATUS_TO_AVAILABILITY[avatar.status] ?? "with-notice",
    freshness: "fresh",
    updatedAtMs: nowMs,
    tools: avatar.tools,
    cutRateKrw: avatar.cutRateKrw > 0 ? avatar.cutRateKrw : undefined,
    genres: undefined,
    secondaryRoleCodes: avatar.secondaryRoleCodes,
    utcOffsetHours: undefined,
    trust: undefined,
  }));
}
