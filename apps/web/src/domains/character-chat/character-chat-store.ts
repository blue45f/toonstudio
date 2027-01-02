/**
 * 캐릭터 토크 스토어 — 프로필·대화·사용량 계측.
 *
 * 게스트-퍼스트 정책(컷츠 스토어와 동일):
 * - 프로필 작성·대화·열람은 로그인 없이 동작하고, 모든 기록은 먼저
 *   이 브라우저(IndexedDB)에 남는다. (구 localStorage 기록은 첫 읽기에 이관된다.)
 * - 로그인 상태에서는 프로필 저장 시 서버(`/api/me/character-chat-profiles`)에도
 *   write-through를 시도한다. 서버가 없거나 실패해도 로컬 기록은 유지된다.
 * - 대화 내용 자체는 서버로 보내지 않는다 — 작가가 받는 건 메시지 수가
 *   아니라 활동 요약(몇 번·얼마나 대화했는지)뿐이다.
 *
 * 사용량 계측은 처음부터 붙인다. 플랫폼 키 경로(월 상한)를 열 때 이 숫자가
 * 그대로 과금·상한 판정의 근거가 된다.
 */

import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { idbJsonStorage } from "@/shared/lib/idb-json-storage";
import { apiGetJson, apiPost } from "@/shared/lib/store-api-post";
import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";

import {
  CHARACTER_CHAT_PROFILE_LIMIT,
  CHARACTER_CHAT_PROFILES_SERVER_PATH,
  CHARACTER_CHAT_STORAGE_KEY,
  buildCharacterChatProfile,
  characterChatProfileToDraft,
  resolveCharacterGreeting,
  reviseCharacterChatProfile,
} from "./character-chat-profile";
import { buildSeedCharacterChatProfiles } from "./character-chat-seed";
import { mergeServerCharacterChatProfiles } from "./character-chat-server-merge";
import { CHARACTER_CONVERSATION_PARTICIPANT_LIMIT, characterConversationParticipantIds } from "./character-chat-conversation";
import type {
  CharacterChatActivitySummary,
  CharacterConversationSummary,
  CharacterChatMessage,
  CharacterChatProfile,
  CharacterChatProfileDraft,
  CharacterChatRole,
  CharacterChatSession,
} from "./character-chat-types";

/** 세션 하나에 유지하는 최근 메시지 상한 — 저장 공간 보호. */
export const CHARACTER_CHAT_SESSION_MESSAGE_LIMIT = 200;

interface ProfileUsageCounters {
  readonly fanMessages: number;
  readonly characterMessages: number;
  readonly blocked: number;
}

const EMPTY_USAGE: ProfileUsageCounters = { fanMessages: 0, characterMessages: 0, blocked: 0 };

export interface CharacterConversationWriteGuard {
  readonly expectedSessionId?: string;
  readonly expectedOwnerId?: string | null;
  readonly speakerProfileId?: string;
}

export interface CharacterChatDeletedProfile {
  readonly profileId: string;
  readonly ownerId: string | null;
  readonly deletedAt: string;
}

interface CharacterChatState {
  readonly profiles: readonly CharacterChatProfile[];
  /** 삭제 기록. 서버 tombstone으로 확인될 때까지 동기화 때 재전송한다. */
  readonly deletedProfiles: readonly CharacterChatDeletedProfile[];
  readonly sessions: readonly CharacterChatSession[];
  readonly usageByProfile: Readonly<Record<string, ProfileUsageCounters>>;

  /** 초안으로 프로필을 만들고 저장한다. 상한을 넘으면 null. */
  createProfile: (draft: CharacterChatProfileDraft) => CharacterChatProfile | null;
  /** 기존 프로필을 초안으로 갱신한다. */
  updateProfile: (profileId: string, draft: CharacterChatProfileDraft) => CharacterChatProfile | null;
  removeProfile: (profileId: string) => void;
  setProfileChatEnabled: (profileId: string, enabled: boolean) => void;
  getProfile: (profileId: string) => CharacterChatProfile | undefined;
  /** 캐릭터와의 대화를 가져오거나(없으면 인사말로) 시작한다. */
  ensureSession: (profileId: string) => CharacterChatSession | null;
  getSession: (profileId: string) => CharacterChatSession | undefined;
  appendMessage: (
    profileId: string, role: CharacterChatRole, text: string, guard?: CharacterConversationWriteGuard,
  ) => CharacterChatMessage | null;
  setConversationParticipants: (profileId: string, participantIds: readonly string[]) => boolean;
  saveConversationSummary: (
    profileId: string, summary: CharacterConversationSummary, guard: CharacterConversationWriteGuard,
  ) => boolean;
  /** 금지 주제 입력이 막힌 횟수를 센다(작가 요약용). */
  recordBlockedTurn: (profileId: string) => void;
  /** 작가 요약 리포트 — 대화 내용은 포함하지 않는다. */
  activitySummary: (profileId: string) => CharacterChatActivitySummary;
  /** 소유자 개념 도입 전·게스트 작성을 현재 계정 소유로 확정한다(데모 시드 제외). */
  claimUnownedProfiles: (ownerId: string) => void;
  /** 로그인 계정의 서버 프로필을 불러와 로컬과 병합하고, 로컬이 최신인 건 올린다. */
  syncProfilesFromServer: () => Promise<void>;
  resetForTests: () => void;
}

/** 현재 세션 계정 ID. 게스트면 null. */
function currentActorId(): string | null {
  return getAuthUserId() ?? null;
}

/**
 * 프로필 변경 가능 여부 — 소유자가 찍힌 프로필은 그 계정만 바꿀 수 있다.
 * 미귀속(레거시·게스트 작성) 프로필은 현재 사용자가 바꿀 수 있고, 관리 화면
 * 진입 시 claim으로 소유가 확정된다.
 */
function canMutateProfile(profile: CharacterChatProfile): boolean {
  const owner = profile.ownerId ?? null;
  return owner === null || owner === currentActorId();
}

/** 대화 세션은 나눈 팬 본인의 것만 이어 읽고 이어 쓴다. */
function findOwnSession(
  sessions: readonly CharacterChatSession[],
  profileId: string,
): CharacterChatSession | undefined {
  const actor = currentActorId();
  return sessions.find(
    (session) => session.profileId === profileId && (session.ownerId ?? null) === actor,
  );
}

function writeThroughProfile(profile: CharacterChatProfile): void {
  // 로그인한 경우에만 서버 미러를 시도한다. 실패해도 로컬이 정본이다.
  if (!getAuthUserId()) return;
  apiPost(CHARACTER_CHAT_PROFILES_SERVER_PATH, profile);
}

function writeThroughProfileRemoval(profileId: string): void {
  if (!getAuthUserId()) return;
  apiPost(
    `${CHARACTER_CHAT_PROFILES_SERVER_PATH}/${encodeURIComponent(profileId)}`,
    {},
    "DELETE",
  );
}

function trimMessages(messages: readonly CharacterChatMessage[]): CharacterChatMessage[] {
  return messages.length > CHARACTER_CHAT_SESSION_MESSAGE_LIMIT
    ? messages.slice(-CHARACTER_CHAT_SESSION_MESSAGE_LIMIT)
    : [...messages];
}

function initialState() {
  return {
    profiles: buildSeedCharacterChatProfiles(),
    deletedProfiles: [] as CharacterChatDeletedProfile[],
    sessions: [] as CharacterChatSession[],
    usageByProfile: {} as Record<string, ProfileUsageCounters>,
  };
}

export const useCharacterChatStore = create<CharacterChatState>()(
  persist(
    (set, get) => ({
      ...initialState(),

      createProfile: (draft) => {
        const state = get();
        if (state.profiles.length >= CHARACTER_CHAT_PROFILE_LIMIT) return null;
        const profile = buildCharacterChatProfile(draft, { ownerId: currentActorId() });
        set({ profiles: [profile, ...state.profiles] });
        writeThroughProfile(profile);
        return profile;
      },

      updateProfile: (profileId, draft) => {
        const state = get();
        const existing = state.profiles.find((profile) => profile.id === profileId);
        if (!existing || !canMutateProfile(existing)) return null;
        const revised = reviseCharacterChatProfile(existing, draft);
        set({
          profiles: state.profiles.map((profile) =>
            profile.id === profileId ? revised : profile,
          ),
        });
        writeThroughProfile(revised);
        return revised;
      },

      removeProfile: (profileId) => {
        const state = get();
        const existing = state.profiles.find((profile) => profile.id === profileId);
        if (!existing || !canMutateProfile(existing)) return;
        set({
          profiles: state.profiles.filter((profile) => profile.id !== profileId),
          sessions: state.sessions.filter((session) => session.profileId !== profileId),
          deletedProfiles: existing.isDemo
            ? state.deletedProfiles
            : [
                ...state.deletedProfiles.filter((entry) => entry.profileId !== profileId),
                {
                  profileId,
                  ownerId: existing.ownerId ?? currentActorId(),
                  deletedAt: new Date().toISOString(),
                },
              ],
        });
        writeThroughProfileRemoval(profileId);
      },

      setProfileChatEnabled: (profileId, enabled) => {
        const state = get();
        const existing = state.profiles.find((profile) => profile.id === profileId);
        if (!existing || existing.chatEnabled === enabled || !canMutateProfile(existing)) return;
        const draft = { ...characterChatProfileToDraft(existing), chatEnabled: enabled };
        const revised = reviseCharacterChatProfile(existing, draft);
        set({
          profiles: state.profiles.map((profile) =>
            profile.id === profileId ? revised : profile,
          ),
        });
        writeThroughProfile(revised);
      },

      getProfile: (profileId) => get().profiles.find((profile) => profile.id === profileId),

      ensureSession: (profileId) => {
        const state = get();
        const existing = findOwnSession(state.sessions, profileId);
        if (existing) return existing;
        const profile = state.profiles.find((item) => item.id === profileId);
        if (!profile) return null;
        const now = new Date().toISOString();
        const greeting: CharacterChatMessage = {
          id: createSecureRandomUuid(),
          role: "character",
          speakerProfileId: profile.id,
          speakerName: profile.characterName,
          text: resolveCharacterGreeting(profile),
          createdAt: now,
        };
        const session: CharacterChatSession = {
          id: createSecureRandomUuid(),
          profileId,
          participantIds: [profileId],
          ownerId: currentActorId(),
          messages: [greeting],
          createdAt: now,
          updatedAt: now,
        };
        set({ sessions: [...state.sessions, session] });
        return session;
      },

      getSession: (profileId) => findOwnSession(get().sessions, profileId),

      setConversationParticipants: (profileId, candidateIds) => {
        const state = get();
        const session = findOwnSession(state.sessions, profileId);
        const uniqueIds = [...new Set([profileId, ...candidateIds])];
        if (!session || uniqueIds.length > CHARACTER_CONVERSATION_PARTICIPANT_LIMIT) return false;
        if (uniqueIds.some((id) => !state.profiles.some(
          (profile) => profile.id === id && (id === profileId || profile.chatEnabled),
        ))) return false;
        set({
          sessions: state.sessions.map((item) => item.id === session.id
            ? { ...item, participantIds: uniqueIds, updatedAt: new Date().toISOString() } : item),
        });
        return true;
      },

      saveConversationSummary: (profileId, summary, guard) => {
        const state = get();
        const session = findOwnSession(state.sessions, profileId);
        if (!session || guard.expectedOwnerId !== currentActorId()
          || guard.expectedSessionId !== session.id || !summary.text.trim()
          || summary.messageIds.length === 0
          || summary.messageIds.some((id) => !session.messages.some((message) => message.id === id))) return false;
        set({
          sessions: state.sessions.map((item) => item.id === session.id ? { ...item, summary } : item),
        });
        return true;
      },

      appendMessage: (profileId, role, text, guard) => {
        const state = get();
        const session = findOwnSession(state.sessions, profileId);
        if (!session || !text.trim()) return null;
        if (guard && "expectedOwnerId" in guard && guard.expectedOwnerId !== currentActorId()) return null;
        if (guard?.expectedSessionId && guard.expectedSessionId !== session.id) return null;
        const recipientIds = characterConversationParticipantIds(profileId, session.participantIds)
          .filter((id) => id === profileId || state.profiles.some((profile) => profile.id === id && profile.chatEnabled));
        const speakerId = guard?.speakerProfileId ?? profileId;
        const speaker = state.profiles.find((item) => item.id === speakerId);
        if (role === "character" && (!speaker || !recipientIds.includes(speakerId))) return null;
        const message: CharacterChatMessage = {
          id: createSecureRandomUuid(),
          role,
          text,
          createdAt: new Date().toISOString(),
          ...(role === "character" && speaker
            ? { speakerProfileId: speaker.id, speakerName: speaker.characterName }
            : { recipientProfileIds: recipientIds }),
        };
        const usageByProfile = { ...state.usageByProfile };
        const usageIds = role === "fan" ? recipientIds : [speakerId];
        for (const id of usageIds) {
          const previous = usageByProfile[id] ?? EMPTY_USAGE;
          usageByProfile[id] = {
            ...previous,
            fanMessages: previous.fanMessages + (role === "fan" ? 1 : 0),
            characterMessages: previous.characterMessages + (role === "character" ? 1 : 0),
          };
        }
        set({
          sessions: state.sessions.map((item) =>
            item.id === session.id
              ? { ...item, messages: trimMessages([...item.messages, message]), updatedAt: message.createdAt }
              : item,
          ),
          usageByProfile,
        });
        return message;
      },

      recordBlockedTurn: (profileId) => {
        const state = get();
        set({
          usageByProfile: {
            ...state.usageByProfile,
            [profileId]: {
              ...(state.usageByProfile[profileId] ?? EMPTY_USAGE),
              blocked: (state.usageByProfile[profileId]?.blocked ?? 0) + 1,
            },
          },
        });
      },

      activitySummary: (profileId) => {
        const state = get();
        const sessions = state.sessions.filter((session) => session.profileId === profileId
          || session.messages.some((message) => message.speakerProfileId === profileId
            || message.recipientProfileIds?.includes(profileId)));
        const usage = state.usageByProfile[profileId] ?? EMPTY_USAGE;
        const lastActiveAt = sessions.reduce<string | null>(
          (latest, session) => (latest === null || session.updatedAt > latest ? session.updatedAt : latest),
          null,
        );
        return {
          profileId,
          sessionCount: sessions.length,
          fanMessageCount: usage.fanMessages,
          characterMessageCount: usage.characterMessages,
          blockedCount: usage.blocked,
          lastActiveAt,
        };
      },

      claimUnownedProfiles: (ownerId) => {
        const state = get();
        if (!state.profiles.some((profile) => !profile.isDemo && (profile.ownerId ?? null) === null)) return;
        set({
          profiles: state.profiles.map((profile) =>
            !profile.isDemo && (profile.ownerId ?? null) === null
              ? { ...profile, ownerId }
              : profile,
          ),
        });
      },

      syncProfilesFromServer: async () => {
        const ownerId = currentActorId();
        if (!ownerId) return;
        const payload = await apiGetJson(CHARACTER_CHAT_PROFILES_SERVER_PATH);
        if (!payload || typeof payload !== "object") return;
        // 응답이 오는 사이 계정이 바뀌었으면 남의 스냅샷을 섞지 않는다.
        if (currentActorId() !== ownerId) return;
        const items = (payload as { items?: unknown }).items;
        const deletedItems = (payload as { deletedItems?: unknown }).deletedItems;
        const localDeletions = get().deletedProfiles.filter(
          (entry) => entry.ownerId === null || entry.ownerId === ownerId,
        );
        const merged = mergeServerCharacterChatProfiles(
          get().profiles, items, ownerId, deletedItems, localDeletions,
        );
        // 서버 tombstone으로 확인된 삭제 기록은 정리하고, 나머지는 재전송한다.
        const confirmed = new Set(
          (Array.isArray(deletedItems) ? deletedItems : [])
            .map((item) => (item as { profileId?: unknown })?.profileId)
            .filter((id): id is string => typeof id === "string"),
        );
        set({
          profiles: merged.profiles,
          deletedProfiles: get().deletedProfiles.filter(
            (entry) => !confirmed.has(entry.profileId),
          ),
        });
        for (const entry of localDeletions) {
          if (!confirmed.has(entry.profileId)) writeThroughProfileRemoval(entry.profileId);
        }
        for (const profile of merged.toUpload) writeThroughProfile(profile);
      },

      resetForTests: () => set({ ...initialState() }),
    }),
    {
      name: CHARACTER_CHAT_STORAGE_KEY,
      version: 1,
      // 대화 기록은 IndexedDB가 정본이다 (구 localStorage 값은 첫 읽기에 이관).
      storage: idbJsonStorage,
    },
  ),
);

/** 캐릭터챗 스토어의 IndexedDB 복원 완료를 구독한다(게이트용). */
export function useCharacterChatHydrated(): boolean {
  return useSyncExternalStore(
    (cb) => useCharacterChatStore.persist.onFinishHydration(cb),
    () => useCharacterChatStore.persist.hasHydrated(),
    () => false,
  );
}
