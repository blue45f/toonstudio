/**
 * 예시 사람 8명과 예시 모집 1건. 사용자가 [예시로 둘러보기]를 켰을 때만 데이터에 합쳐지고,
 * 머리 상태 글·탭 숫자에는 세지 않는다. 신뢰 지표 숫자는 붙이지 않는다(지어낸 값이 된다).
 * 시간대(utcOffsetHours)는 측정값이 아니라 예시 설정값이다 — 화면이 "예시 설정값"이라고 밝힌다.
 * 예시 이름은 우리가 쓴 글이라 영어 화면에서는 영어 이름으로 바꾼다.
 */

import { getPlazaAvatarGeoMeta, GLOBAL_PLAZA_SAMPLE_AVATARS } from "../plaza-global-sourcing-catalog";
import type { PlazaAssistantAvatar } from "../mmorpg-plaza-matching";

import { zoneOfRole } from "./plaza-guild-icons";
import type { PlazaAvailability, PlazaPerson, PlazaPost } from "./plaza-types";

/** 예시 인물 영문 이름(카탈로그 ID → 이름). */
export const EXAMPLE_NAME_EN: Readonly<Record<string, string>> = Object.freeze({
  "av-1": "Luna the inker",
  "av-2": "Kai, arcane effects",
  "av-3": "Hayul, Blender sets",
  "av-sea-vn": "Linh, flats in Hanoi",
  "av-sea-id": "Rafi, color in Jakarta",
  "av-sea-ph": "Maya, line art in Manila",
  "av-jp-tokyo": "Haru, lettering in Tokyo",
  "av-sea-th": "Mint, 3D in Bangkok",
});

export const EXAMPLE_POST_ID = "example-post-line-art";

function availabilityOf(status: PlazaAssistantAvatar["status"]): PlazaAvailability {
  if (status === "urgent-sub-ready") return "now";
  if (status === "online-ready") return "with-notice";
  return "on-deadline";
}

export function exampleName(avatar: { readonly id: string; readonly nickname: string }, isKo: boolean): string {
  if (isKo) return avatar.nickname;
  return EXAMPLE_NAME_EN[avatar.id] ?? avatar.id;
}

/** 예시 사람. nowMs는 '방금 소식'으로 보이게 하는 기준 시각. */
export function examplePeople(nowMs: number, isKo: boolean): readonly PlazaPerson[] {
  return GLOBAL_PLAZA_SAMPLE_AVATARS.map((avatar, index) => ({
    id: avatar.id,
    provenance: "example" as const,
    name: exampleName(avatar, isKo),
    roleCode: avatar.roleCode,
    zone: zoneOfRole(avatar.roleCode),
    availability: availabilityOf(avatar.status),
    freshness: "fresh" as const,
    updatedAtMs: nowMs - index * 60_000,
    tools: avatar.tools,
    cutRateKrw: avatar.cutRateKrw,
    genres: avatar.preferredGenres,
    secondaryRoleCodes: avatar.secondaryRoleCodes,
    utcOffsetHours: getPlazaAvatarGeoMeta(avatar.id)?.utcOffsetHours,
    trust: undefined,
  }));
}

/** 예시 모집 1건(선화 자리 하나). */
export function examplePosts(isKo: boolean): readonly PlazaPost[] {
  return [
    {
      postId: EXAMPLE_POST_ID,
      provenance: "example",
      sync: "synced",
      mine: false,
      title: isKo ? "주간 액션물 선화 대타" : "Weekly action series, line art cover",
      studioName: null,
      genre: "modern-fantasy",
      slots: [
        { slotId: "example-slot-line", roleCode: "001.003", requiredCount: 1, filledIds: [], budgetPerCutKrw: 18000, urgent: true },
      ],
    },
  ];
}
