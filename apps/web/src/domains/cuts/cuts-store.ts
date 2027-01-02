/**
 * 컷츠 스토어 — 조회수·좋아요 집계와 피드 상태.
 *
 * 게스트-퍼스트 정책:
 * - 둘러보기(피드 시청·미리보기)는 로그인 없이 동작하고, 조회수/좋아요는
 *   항상 로컬(IndexedDB)에 먼저 기록된다. (구 localStorage 기록은 첫 읽기에 이관된다.)
 * - 로그인 상태에서는 로컬 기록과 함께 서버(`/api/cuts/...`)에도 전송을
 *   시도한다. 서버가 없거나 실패하면 로컬 기록은 유지되고, 전송 큐는
 *   다음 기회에 재시도한다(게스트 기록 유실 없음).
 * - 좋아요·게시 같은 보호 동작은 게스트에게 로그인 유도를 반환한다.
 */

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useSyncExternalStore } from "react";

import { apiPostJson } from "@/shared/lib/store-api-post";
import { idbJsonStorage } from "@/shared/lib/idb-json-storage";

import { remixEpisodePolicyKey, remixTitlePolicyKey } from "./cuts-remix";
import type { CutsViewEvent } from "./cuts-rewards";
import type { CutsClip } from "./cuts-types";

const STORAGE_KEY = "toonstudio-cuts-store-v1";
const MAX_CLIPS = 200;
const MAX_PENDING_SYNC = 200;
/** 리워드 정산용 조회 이벤트 원장 상한 — 오래된 이벤트부터 버린다. */
const MAX_VIEW_EVENTS = 1000;

export interface LikeResult {
  readonly liked: boolean;
  /** 게스트라서 로그인 유도가 필요한 경우 true. */
  readonly needsLogin: boolean;
}

export interface RemixToggleResult {
  /** 토글이 실제 반영됐는지. */
  readonly applied: boolean;
  /** 게스트라서 로그인 유도가 필요한 경우 true. */
  readonly needsLogin: boolean;
}

interface PendingSyncItem {
  readonly kind: "view" | "like" | "unlike";
  readonly clipId: string;
  /** 큐에 쌓인 계정. 계정이 바뀌면 남의 기록을 전송하지 않는다. 게스트 조회는 null. */
  readonly actorId?: string | null;
}

interface CutsState {
  /** 게시된 클립 (최신순). */
  readonly clips: readonly CutsClip[];
  /** 좋아요한 클립 ID. */
  readonly likedClipIds: readonly string[];
  /** 이 브라우저에서 조회수를 기록한 클립 ID (중복 집계 방지). */
  readonly viewedClipIds: readonly string[];
  /** 서버 전송 대기 큐 (로그인 시에만 소진). */
  readonly pendingSync: ReadonlyArray<PendingSyncItem>;
  /** New intent signal, independent of queue removal or delivery failures. */
  readonly syncEnqueueVersion: number;
  /**
   * 팬 리믹스 허용 토글 오버라이드 (정책 키 → 허용 여부).
   * 회차 선언값보다 우선하며, 판정은 cuts-remix의 resolveRemixAllowed가 한다.
   */
  readonly remixPolicyOverrides: Readonly<Record<string, boolean>>;
  /**
   * 리워드 펀드 정산용 조회 이벤트 원장 — 실제로 본 시간까지 남긴다.
   * 유효 조회 판정(시청 비율·상한)은 cuts-rewards가 이 원장으로 한다.
   */
  readonly viewEvents: readonly CutsViewEvent[];
  /**
   * 계정별 좋아요·리믹스 정책 파티션. likedClipIds·remixPolicyOverrides는
   * 활성 계정의 뷰이고, 계정 전환 시 bindCutsOwner가 통째로 갈아끼운다.
   * undefined면 아직 어떤 계정에도 귀속되지 않은 레거시 상태(첫 bind가 claim).
   */
  readonly activeOwnerKey: string | undefined;
  readonly likedByActor: Readonly<Record<string, readonly string[]>>;
  readonly remixOverridesByActor: Readonly<
    Record<string, Readonly<Record<string, boolean>>>
  >;

  /** 활성 계정을 바꾸고 좋아요·리믹스 정책을 그 계정 파티션으로 교체한다. */
  bindCutsOwner: (actorId: string | null) => void;
  publishClip: (clip: CutsClip) => void;
  /** 견본을 채운다. 이미 있는 견본은 그림과 대사만 지금 것으로 바꾸고 조회·좋아요·순서는 그대로 둔다. */
  ensureSamples: (samples: readonly CutsClip[]) => void;
  /** 조회수 기록 — 이미 본 클립이면 false 반환. */
  recordView: (clipId: string) => boolean;
  /** 조회 이벤트를 원장에 쌓는다 (리워드 정산 입력). */
  recordViewEvent: (event: CutsViewEvent) => void;
  /** 좋아요 토글 — 게스트면 needsLogin=true. */
  toggleLike: (clipId: string, actorId: string | null) => LikeResult;
  /**
   * 팬 리믹스 허용 토글 — episodeNumber가 있으면 회차 단위, 없으면 작품 단위.
   * 게스트면 needsLogin=true를 반환하고 상태를 바꾸지 않는다.
   */
  setRemixAllowed: (
    target: { readonly titleId: string; readonly episodeNumber?: number },
    allowed: boolean,
    actorId: string | null,
  ) => RemixToggleResult;
  /** 서버 전송 큐 소진 — 로그인 사용자만 호출. */
  flushSyncQueue: () => Promise<void>;
  getClip: (clipId: string) => CutsClip | undefined;
  resetForTests: () => void;
}

function trimClips(clips: readonly CutsClip[]): CutsClip[] {
  return [...clips].slice(0, MAX_CLIPS);
}

function clipById(clips: readonly CutsClip[], clipId: string): CutsClip | undefined {
  return clips.find((clip) => clip.id === clipId);
}

/**
 * 서버 전송 — 실패해도 로컬 상태에는 영향을 주지 않는다.
 * 4xx(형식 오류 등)는 재시도해도 같으므로 큐에서 버리고, 5xx·네트워크만 남긴다.
 */
async function sendCutsEvent(item: PendingSyncItem): Promise<"done" | "drop" | "retry"> {
  const result = await apiPostJson(
    `/api/cuts/${encodeURIComponent(item.clipId)}/${item.kind}`,
    { clipId: item.clipId },
  );
  if (result.ok) return "done";
  return result.status >= 400 && result.status < 500 && result.status !== 408 && result.status !== 429 ? "drop" : "retry";
}

let activeDrain: Promise<void> | null = null;

export const useCutsStore = create<CutsState>()(
  persist(
    (set, get) => ({
      clips: [],
      likedClipIds: [],
      viewedClipIds: [],
      pendingSync: [],
      syncEnqueueVersion: 0,
      remixPolicyOverrides: {},
      viewEvents: [],
      activeOwnerKey: undefined,
      likedByActor: {},
      remixOverridesByActor: {},

      bindCutsOwner: (actorId) => {
        const key = actorId ?? "guest";
        const state = get();
        if (state.activeOwnerKey === key) return;
        // 이전 계정의 뷰를 그 계정 파티션에 도로 넣어 둔다. 아직 귀속 전
        // (레거시)이면 파티션이 비어 있을 때만 활성 뷰를 첫 계정이 claim 하고,
        // 토글 write-through로 이미 귀속된 기록이 있으면 그쪽을 정본으로 본다.
        const likedByActor =
          state.activeOwnerKey === undefined
            ? Object.keys(state.likedByActor).length === 0
              ? { ...state.likedByActor, [key]: state.likedClipIds }
              : state.likedByActor
            : {
                ...state.likedByActor,
                [state.activeOwnerKey]: state.likedClipIds,
              };
        const remixOverridesByActor =
          state.activeOwnerKey === undefined
            ? Object.keys(state.remixOverridesByActor).length === 0
              ? { ...state.remixOverridesByActor, [key]: state.remixPolicyOverrides }
              : state.remixOverridesByActor
            : {
                ...state.remixOverridesByActor,
                [state.activeOwnerKey]: state.remixPolicyOverrides,
              };
        set({
          activeOwnerKey: key,
          likedByActor,
          remixOverridesByActor,
          likedClipIds: likedByActor[key] ?? [],
          remixPolicyOverrides: remixOverridesByActor[key] ?? {},
        });
      },

      publishClip: (clip) => {
        set((state) => {
          const withoutDuplicate = state.clips.filter((existing) => existing.id !== clip.id);
          return { clips: trimClips([clip, ...withoutDuplicate]) };
        });
      },

      ensureSamples: (samples) => {
        set((state) => {
          if (state.clips.length === 0) return { clips: trimClips(samples) };
          const sampleById = new Map(samples.map((sample) => [sample.id, sample]));
          let changed = false;
          const clips = state.clips.map((clip) => {
            const sample = sampleById.get(clip.id);
            // 같은 회차를 사람이 직접 만들어 올렸으면 그 사람의 클립이다. 건드리지 않는다.
            if (!sample || sample.createdBy !== clip.createdBy) return clip;
            const { views, likes, createdAt, publishedAt } = clip;
            const current = { ...sample, views, likes, createdAt, publishedAt };
            if (JSON.stringify(current) === JSON.stringify(clip)) return clip;
            changed = true;
            return current;
          });
          return changed ? { clips } : state;
        });
      },

      recordView: (clipId) => {
        const state = get();
        if (state.viewedClipIds.includes(clipId)) return false;
        const clip = clipById(state.clips, clipId);
        if (!clip) return false;
        set({
          clips: state.clips.map((existing) =>
            existing.id === clipId ? { ...existing, views: existing.views + 1 } : existing,
          ),
          viewedClipIds: [...state.viewedClipIds, clipId],
          syncEnqueueVersion: state.syncEnqueueVersion + 1,
          pendingSync: [
            ...state.pendingSync,
            {
              kind: "view" as const,
              clipId,
              actorId:
                state.activeOwnerKey && state.activeOwnerKey !== "guest"
                  ? state.activeOwnerKey
                  : null,
            },
          ].slice(-MAX_PENDING_SYNC),
        });
        return true;
      },

      recordViewEvent: (event) => {
        set((state) => ({
          viewEvents: [...state.viewEvents, event].slice(-MAX_VIEW_EVENTS),
        }));
      },

      toggleLike: (clipId, actorId) => {
        if (!actorId) return { liked: false, needsLogin: true };
        const state = get();
        const clip = clipById(state.clips, clipId);
        if (!clip) return { liked: false, needsLogin: false };
        const liked = state.likedClipIds.includes(clipId);
        const delta = liked ? -1 : 1;
        const nextLikedClipIds = liked
          ? state.likedClipIds.filter((id) => id !== clipId)
          : [...state.likedClipIds, clipId];
        set({
          clips: state.clips.map((existing) =>
            existing.id === clipId
              ? { ...existing, likes: Math.max(0, existing.likes + delta) }
              : existing,
          ),
          likedClipIds: nextLikedClipIds,
          // bind 전 토글이 와도 누른 계정 파티션에 바로 기록한다.
          likedByActor: { ...state.likedByActor, [actorId]: nextLikedClipIds },
          syncEnqueueVersion: state.syncEnqueueVersion + 1,
          pendingSync: [
            ...state.pendingSync.filter((item) => item.clipId !== clipId || item.kind === "view" || item.actorId !== actorId),
            { kind: liked ? "unlike" as const : "like" as const, clipId, actorId },
          ].slice(-MAX_PENDING_SYNC),
        });
        return { liked: !liked, needsLogin: false };
      },

      setRemixAllowed: (target, allowed, actorId) => {
        if (!actorId) return { applied: false, needsLogin: true };
        const key =
          target.episodeNumber !== undefined
            ? remixEpisodePolicyKey(target.titleId, target.episodeNumber)
            : remixTitlePolicyKey(target.titleId);
        set((state) => {
          const nextOverrides = { ...state.remixPolicyOverrides, [key]: allowed };
          return {
            remixPolicyOverrides: nextOverrides,
            remixOverridesByActor: {
              ...state.remixOverridesByActor,
              [actorId]: nextOverrides,
            },
          };
        });
        return { applied: true, needsLogin: false };
      },

      flushSyncQueue: () => {
        if (activeDrain) return activeDrain;
        // Only one send is outstanding. Re-read current intent after each send;
        // a superseded item must not be reinserted by an old retry result.
        const attempted = new Set<PendingSyncItem>();
        activeDrain = Promise.resolve().then(async () => {
          while (true) {
            const { pendingSync, activeOwnerKey } = get();
            if (!activeOwnerKey || activeOwnerKey === "guest") return;
            const item = pendingSync.find((candidate) => !attempted.has(candidate)
              && (!candidate.actorId || candidate.actorId === activeOwnerKey));
            if (!item) return;
            attempted.add(item);
            const outcome = await sendCutsEvent(item);
            if (outcome !== "retry") {
              set((current) => ({ pendingSync: current.pendingSync.filter((candidate) => candidate !== item) }));
            }
          }
        }).finally(() => { activeDrain = null; });
        return activeDrain;
      },

      getClip: (clipId) => clipById(get().clips, clipId),

      resetForTests: () => {
        set({
          clips: [],
          likedClipIds: [],
          viewedClipIds: [],
          pendingSync: [],
          syncEnqueueVersion: 0,
          remixPolicyOverrides: {},
          viewEvents: [],
          activeOwnerKey: undefined,
          likedByActor: {},
          remixOverridesByActor: {},
        });
      },
    }),
    {
      name: STORAGE_KEY,
      // 클립·조회 이벤트는 IndexedDB가 정본이다 (구 localStorage 값은 첫 읽기에 이관).
      storage: idbJsonStorage,
      partialize: (state) => ({
        clips: state.clips,
        likedClipIds: state.likedClipIds,
        viewedClipIds: state.viewedClipIds,
        pendingSync: state.pendingSync,
        remixPolicyOverrides: state.remixPolicyOverrides,
        viewEvents: state.viewEvents,
        activeOwnerKey: state.activeOwnerKey,
        likedByActor: state.likedByActor,
        remixOverridesByActor: state.remixOverridesByActor,
      }),
    },
  ),
);

/** 피드용 클립 목록 (게시 최신순). */
export function selectCutsFeed(state: CutsState): readonly CutsClip[] {
  return state.clips;
}

/** 컷츠 스토어 복원 완료 여부 — 복원 전 상호작용·판정을 게이트할 때 쓴다. */
export function useCutsHydrated(): boolean {
  return useSyncExternalStore(
    (cb) => useCutsStore.persist.onFinishHydration(cb),
    () => useCutsStore.persist.hasHydrated(),
    () => false,
  );
}

/** 조회수·좋아요를 사람이 읽기 좋게 축약 (예: 1.2만). */
export function formatCutsCount(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "0";
  if (value < 1000) return `${Math.floor(value)}`;
  if (value < 10000) return `${(value / 1000).toFixed(1).replace(/\.0$/, "")}천`;
  return `${(value / 10000).toFixed(1).replace(/\.0$/, "")}만`;
}
