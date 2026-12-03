/**
 * 광장 데이터 한 묶음. 서버 값이 기본이고, 예시는 예시 모드를 켰을 때만 뒤에 붙는다(숫자에는 넣지 않는다).
 *
 * 셸은 광장 안에 `<PlazaStreamBridge />`를 한 번 렌더해야 스트림이 붙는다(반환값의 `StreamBridge`와 같은 컴포넌트).
 * 다리가 없으면 스트림이 끊긴 것으로 보고 30초 폴링한다.
 */

import { useEffect, useMemo, useState } from "react";

import { getAuthSession } from "@/domains/auth/public/session/auth-session-state";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import type { EcosystemStreamStatus } from "@/platform/use-studio-ecosystem-stream";
import { useI18n } from "@/shared/lib/i18n";

import { isKoreanLang, plazaText } from "./plaza-copy";
import { examplePeople, examplePosts } from "./plaza-examples";
import { derivePlazaLiveness, isPlazaSlowLoad, LIVE_WINDOW_MS, plazaAsOf, POLLING_WINDOW_MS, SLOW_LOAD_MS } from "./plaza-liveness";
import { readExampleMode, writeExampleMode } from "./plaza-local-store";
import { adaptPresence, attachTrust } from "./plaza-presence-adapter";
import { resourceData } from "./plaza-resource";
import { usePlazaStore } from "./plaza-store";
import type { PlazaActor, PlazaAssignedToMe, PlazaData } from "./plaza-types";
import { PlazaStreamBridge, usePlazaConnection } from "./use-plaza-connection";
import { usePlazaPosts } from "./use-plaza-posts";
import { usePlazaPresence } from "./use-plaza-presence";
import { usePlazaSelfPresence } from "./use-plaza-self-presence";
import { usePlazaTrust } from "./use-plaza-trust";

/** `PlazaData`에 셸이 쓰는 값 몇 개를 더한 것(PlazaData 자리에 그대로 넘길 수 있다). */
export interface PlazaDataResult extends PlazaData {
  /** 첫 불러오기가 5초를 넘김 → 불러오는 글을 '오래 걸리고 있어요'로. */
  readonly slowLoad: boolean;
  readonly online: boolean;
  readonly streamStatus: EcosystemStreamStatus;
  /** 서버에서 온 사람·모집 수(예시 제외). 머리 상태 글과 탭 숫자는 이 값만 쓴다. */
  readonly serverPeopleCount: number;
  readonly serverPostCount: number;
  /** 셸이 광장 안에 한 번 렌더하는 스트림 다리. */
  readonly StreamBridge: typeof PlazaStreamBridge;
}

function useActor(): PlazaActor {
  const userId = useAuthActorId();
  return useMemo(() => {
    if (!userId) return { userId: null, displayName: null };
    const session = getAuthSession();
    const name = session && session.user.id === userId && typeof session.user.name === "string" ? session.user.name.trim() : "";
    return { userId, displayName: name || null };
  }, [userId]);
}

/** 다음 경계(느린 불러오기 5초·실시간 90초·폴링 70초)에 한 번 다시 계산하게 하는 시계. */
function useBoundaryClock(deadline: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (deadline === null || deadline < now) return undefined;
    const wait = deadline - now + 1;
    const id = globalThis.setTimeout(() => setNow(Date.now()), wait);
    return () => globalThis.clearTimeout(id);
  }, [deadline, now]);
  return now;
}

export function usePlazaData(): PlazaDataResult {
  const lang = useI18n((state) => state.lang);
  const isKo = isKoreanLang(lang);
  const actor = useActor();
  const connection = usePlazaConnection();
  const exampleMode = usePlazaStore((state) => state.exampleMode);
  const setExampleMode = usePlazaStore((state) => state.setExampleMode);

  // 예시 모드는 같은 세션 안에서만 기억한다(사용자가 켠 것 — 자동으로 끄지 않는다).
  useEffect(() => {
    if (readExampleMode()) setExampleMode(true);
  }, [setExampleMode]);
  useEffect(() => {
    writeExampleMode(exampleMode);
  }, [exampleMode]);

  const nickname = actor.displayName ?? (actor.userId ? plazaText(lang, "self.fallbackName", { id: actor.userId.slice(0, 4) }) : "");
  const presence = usePlazaPresence();
  const trust = usePlazaTrust();
  const postsApi = usePlazaPosts({ actor, studioName: nickname, online: connection.online });
  const selfApi = usePlazaSelfPresence(actor.userId, nickname);

  const snapshot = resourceData(presence.resource);
  const adapted = useMemo(
    () => adaptPresence(snapshot ? snapshot.items : [], { nowMs: snapshot ? snapshot.fetchedAtMs : 0, selfUserId: actor.userId }),
    [snapshot, actor.userId],
  );
  const serverPeople = useMemo(() => attachTrust(adapted.people, trust), [adapted.people, trust]);

  // 예시는 켠 순간을 '방금 소식' 기준으로 쓴다.
  const [exampleClock] = useState(() => Date.now());
  const people = useMemo(
    () => (exampleMode ? [...serverPeople, ...examplePeople(exampleClock, isKo)] : serverPeople),
    [serverPeople, exampleMode, isKo, exampleClock],
  );
  const posts = useMemo(
    () => (exampleMode ? [...postsApi.posts, ...examplePosts(isKo)] : postsApi.posts),
    [postsApi.posts, exampleMode, isKo],
  );

  const asOfMs = plazaAsOf(presence.resource, postsApi.resource);
  const loadingSince = [presence.resource, postsApi.resource]
    .map((r) => (r.kind === "loading" && !r.retrying && r.prevOkAt === undefined ? r.sinceMs + SLOW_LOAD_MS : null))
    .filter((v): v is number => v !== null);
  let deadline: number | null = loadingSince.length > 0 ? Math.min(...loadingSince) : null;
  if (deadline === null && asOfMs !== null) {
    deadline = asOfMs + (connection.streamStatus === "connected" ? LIVE_WINDOW_MS : POLLING_WINDOW_MS);
  }
  const now = useBoundaryClock(deadline);
  const liveness = derivePlazaLiveness({
    streamStatus: connection.streamStatus,
    online: connection.online,
    people: presence.resource,
    posts: postsApi.resource,
    now,
  });
  const slowLoad = isPlazaSlowLoad(liveness, [presence.resource, postsApi.resource], now);

  const userId = actor.userId;
  const events = connection.events;
  const serverPosts = postsApi.posts;
  const assignedToMe = useMemo<readonly PlazaAssignedToMe[]>(() => {
    if (!userId) return [];
    const out = new Map<string, PlazaAssignedToMe>();
    for (const event of events) {
      if (event.type !== "plaza.slot_assigned" || event.payload.avatarId !== userId) continue;
      const { partyId, slotId } = event.payload;
      if (typeof partyId === "string" && typeof slotId === "string") out.set(`${partyId}/${slotId}`, { postId: partyId, slotId });
    }
    // 페이지를 떠나 있는 동안 받은 배정: 이미 받은 서버 모집의 채운 사람 목록으로 보강한다.
    for (const post of serverPosts) {
      if (post.provenance !== "server") continue;
      for (const slot of post.slots) {
        if (slot.filledIds.includes(userId)) out.set(`${post.postId}/${slot.slotId}`, { postId: post.postId, slotId: slot.slotId });
      }
    }
    return [...out.values()];
  }, [userId, events, serverPosts]);

  const reloadPresence = presence.reload;
  const reloadPosts = postsApi.reload;
  const reload = useMemo(
    () => () => {
      reloadPresence();
      reloadPosts();
    },
    [reloadPresence, reloadPosts],
  );

  return {
    people,
    posts,
    liveness,
    asOfMs,
    hiddenStaleCount: adapted.hiddenStaleCount,
    self: selfApi.self,
    actor,
    streamEvents: events,
    reload,
    postOpening: postsApi.post,
    retryPost: postsApi.retry,
    discardPost: postsApi.discard,
    hidePost: postsApi.hide,
    assign: postsApi.assign,
    assignedToMe,
    setSelf: selfApi.setSelf,
    leavePlaza: selfApi.leavePlaza,
    slowLoad,
    online: connection.online,
    streamStatus: connection.streamStatus,
    serverPeopleCount: serverPeople.length,
    serverPostCount: postsApi.serverPostCount,
    StreamBridge: PlazaStreamBridge,
  };
}
