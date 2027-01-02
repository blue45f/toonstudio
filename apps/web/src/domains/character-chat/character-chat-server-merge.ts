/**
 * 서버 프로필 스냅샷과 로컬 프로필의 병합 — 순수 로직.
 *
 * 규칙:
 * - 같은 ID는 updatedAt이 더 최근인 쪽이 이긴다. 동률이면 서버가 이긴다
 *   (다른 기기에서 확정된 값이 이 기기의 오래된 복사본을 덮지 않게).
 * - 로컬에만 있는 내 프로필(미귀속 포함)은 유지하고 업로드 대상으로 돌려준다.
 * - 다른 계정 소유 로컬 프로필과 데모 시드는 건드리지 않는다.
 * - 서버 응답은 신뢰 경계 밖이라 형태를 검증해 통과한 것만 받는다.
 */

import { CHARACTER_CHAT_PROFILE_LIMIT } from "./character-chat-profile";
import type { CharacterChatProfile } from "./character-chat-types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, max: number): string | null {
  return typeof value === "string" && value.length <= max ? value : null;
}

function nullableText(value: unknown, max: number): string | null | undefined {
  if (value === null || value === undefined) return null;
  return text(value, max) ?? undefined;
}

/** 서버 항목 하나를 프로필로 검증한다. 어긋나면 null. */
export function parseServerCharacterChatProfile(
  value: unknown,
  ownerId: string,
): CharacterChatProfile | null {
  if (!isRecord(value)) return null;
  const id = text(value.id, 80);
  const characterName = text(value.characterName, 40);
  const workTitle = text(value.workTitle, 60);
  const workSlug = nullableText(value.workSlug, 80);
  const authorName = text(value.authorName, 40);
  const description = text(value.description, 120);
  const personality = text(value.personality, 600);
  const speechStyle = text(value.speechStyle, 300);
  const worldview = text(value.worldview, 1200);
  const greeting = text(value.greeting, 200);
  const appearanceHint = text(value.appearanceHint, 200);
  const avatarUrl = nullableText(value.avatarUrl, 500);
  const canonSheetId = nullableText(value.canonSheetId, 80);
  const createdAt = text(value.createdAt, 40);
  const updatedAt = text(value.updatedAt, 40);
  if (
    !id || characterName === null || workTitle === null || workSlug === undefined
    || authorName === null || description === null || personality === null
    || speechStyle === null || worldview === null || greeting === null
    || appearanceHint === null || avatarUrl === undefined || canonSheetId === undefined
    || !createdAt || !updatedAt
    || typeof value.chatEnabled !== "boolean"
    || !Array.isArray(value.forbiddenTopics)
    || value.forbiddenTopics.length > 12
    || value.forbiddenTopics.some((topic) => typeof topic !== "string" || topic.length > 40)
    || (avatarUrl !== null
      && !avatarUrl.startsWith("/")
      && !avatarUrl.startsWith("https://")
      && !avatarUrl.startsWith("http://"))
  ) {
    return null;
  }
  const voice = isRecord(value.voice)
    && (value.voice.voiceURI === null || typeof value.voice.voiceURI === "string")
    && (value.voice.gender === "female" || value.voice.gender === "male" || value.voice.gender === "neutral")
    && typeof value.voice.rate === "number" && value.voice.rate >= 0.5 && value.voice.rate <= 2
    && typeof value.voice.pitch === "number" && value.voice.pitch >= 0.5 && value.voice.pitch <= 2
    ? {
        voiceURI: value.voice.voiceURI as string | null,
        gender: value.voice.gender,
        rate: value.voice.rate,
        pitch: value.voice.pitch,
      }
    : undefined;
  return {
    id,
    characterName,
    workTitle,
    workSlug,
    authorName,
    description,
    personality,
    speechStyle,
    worldview,
    greeting,
    forbiddenTopics: value.forbiddenTopics as string[],
    appearanceHint,
    avatarUrl,
    canonSheetId,
    chatEnabled: value.chatEnabled,
    // 서버 정본은 데모가 아니고 소유자는 세션 사용자로 고정한다.
    isDemo: false,
    ownerId,
    ...(voice ? { voice } : {}),
    createdAt,
    updatedAt,
  };
}

export interface CharacterChatServerMergeResult {
  readonly profiles: readonly CharacterChatProfile[];
  /** 로컬이 더 최근이거나 로컬에만 있어 서버로 올려야 하는 프로필. */
  readonly toUpload: readonly CharacterChatProfile[];
}

export interface CharacterChatProfileDeletion {
  readonly profileId: string;
  readonly deletedAt: string;
}

function parseDeletions(value: unknown): readonly CharacterChatProfileDeletion[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!isRecord(item)) return [];
    const profileId = text(item.profileId, 80);
    const deletedAt = text(item.deletedAt, 40);
    return profileId && deletedAt ? [{ profileId, deletedAt }] : [];
  });
}

export function mergeServerCharacterChatProfiles(
  local: readonly CharacterChatProfile[],
  serverItems: unknown,
  ownerId: string,
  deletedItems?: unknown,
  localDeletions: readonly CharacterChatProfileDeletion[] = [],
): CharacterChatServerMergeResult {
  // 삭제 tombstone(서버·로컬)보다 최근이 아닌 프로필은 되살리지 않는다.
  const deletedAtById = new Map<string, string>();
  for (const deletion of [...parseDeletions(deletedItems), ...localDeletions]) {
    const known = deletedAtById.get(deletion.profileId);
    if (!known || deletion.deletedAt > known) {
      deletedAtById.set(deletion.profileId, deletion.deletedAt);
    }
  }
  const tombstoned = (profile: CharacterChatProfile): boolean => {
    const deletedAt = deletedAtById.get(profile.id);
    return deletedAt !== undefined && profile.updatedAt <= deletedAt;
  };
  const serverProfiles = (Array.isArray(serverItems) ? serverItems : [])
    .map((item) => parseServerCharacterChatProfile(item, ownerId))
    .filter((profile): profile is CharacterChatProfile => profile !== null)
    .filter((profile) => !tombstoned(profile));
  const serverById = new Map(serverProfiles.map((profile) => [profile.id, profile]));
  const merged: CharacterChatProfile[] = [];
  const toUpload: CharacterChatProfile[] = [];
  const seen = new Set<string>();

  for (const profile of local) {
    seen.add(profile.id);
    const server = serverById.get(profile.id);
    const mine = !profile.isDemo
      && ((profile.ownerId ?? null) === null || (profile.ownerId ?? null) === ownerId);
    if (!server) {
      // 내 프로필이 삭제 기록보다 오래됐으면 로컬에서도 지운다.
      if (mine && tombstoned(profile)) continue;
      merged.push(profile);
      if (mine) toUpload.push({ ...profile, ownerId });
      continue;
    }
    if (!mine) {
      // 다른 계정/데모와 ID가 겹치면 로컬을 지키고 서버본은 버린다.
      merged.push(profile);
      continue;
    }
    if (profile.updatedAt > server.updatedAt) {
      const claimed = { ...profile, ownerId };
      merged.push(claimed);
      toUpload.push(claimed);
    } else {
      merged.push(server);
    }
  }
  for (const server of serverProfiles) {
    if (!seen.has(server.id)) merged.push(server);
  }

  // 상한을 넘으면 최근 수정된 비데모부터 남긴다. 데모는 항상 유지한다.
  const demos = merged.filter((profile) => profile.isDemo);
  const owned = merged
    .filter((profile) => !profile.isDemo)
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
    .slice(0, CHARACTER_CHAT_PROFILE_LIMIT);
  const keptIds = new Set(owned.map((profile) => profile.id));
  return {
    profiles: [...owned, ...demos],
    toUpload: toUpload.filter((profile) => keptIds.has(profile.id)),
  };
}
