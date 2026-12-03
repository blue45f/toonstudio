/**
 * 모집 목록(서버) + 이 기기에서 보내는 중·초안·실패한 모집 + 쓰기(올리기·다시 보내기·지우기·숨기기·자리에 넣기).
 * 재조회: `plaza.party_created`·`plaza.slot_assigned` 사건 300ms 디바운스, 올리기 성공 뒤 1회(응답에 slotId가 없다).
 * 자리에 넣기는 내 모집에서만 — 남의 모집·예시·손님·오프라인이면 서버를 부르지 않고 거절한다.
 */

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";

import { adaptParties } from "./plaza-presence-adapter";
import { localPostToPlazaPost, PlazaPostOutbox } from "./plaza-post-outbox";
import type { PlazaPostContext } from "./plaza-post-outbox";
import { isExamplePersonId } from "./plaza-provenance";
import { PlazaPoller, resourceData, resourceOkAt } from "./plaza-resource";
import type { PlazaResource } from "./plaza-resource";
import type { PlazaActor, PlazaPost, PlazaPostOpeningInput } from "./plaza-types";
import { PlazaWriteFailure, toPlazaWriteFailure } from "./plaza-write-errors";
import { usePlazaPollerWiring, watchPlazaEvents } from "./use-plaza-connection";

export const POSTS_REFRESH_EVENTS: readonly string[] = Object.freeze(["plaza.party_created", "plaza.slot_assigned"]);

async function fetchParties(): Promise<readonly unknown[]> {
  const response = await studioEcosystemClient.listPlazaParties();
  return Array.isArray(response?.parties) ? response.parties : [];
}

interface AssignInput {
  readonly serverPosts: readonly PlazaPost[];
  readonly postId: string;
  readonly slotId: string;
  readonly personId: string;
  readonly userId: string | null;
  readonly online: boolean;
  readonly onAssigned: () => void;
}

/**
 * 자리에 넣기. 서버는 소유자·동의를 확인하지 않으므로 내 모집(이 기기 기록)이 아니면 여기서 막는다(서버 호출 0).
 * 예시 사람·손님·오프라인도 부르지 않는다. 실패는 PlazaWriteFailure 로 던진다.
 */
export async function assignInMyPost(input: AssignInput): Promise<{ handoffReviewPath?: string }> {
  const target = input.serverPosts.find((p) => p.postId === input.postId);
  const slot = target ? target.slots.find((s) => s.slotId === input.slotId) : undefined;
  if (!target || !slot || !target.mine || target.provenance !== "server" || isExamplePersonId(input.personId) || !input.userId) {
    throw new PlazaWriteFailure("rejected");
  }
  if (!input.online) throw new PlazaWriteFailure("offline");
  let response: Awaited<ReturnType<typeof studioEcosystemClient.assignPlazaSlot>>;
  try {
    response = await studioEcosystemClient.assignPlazaSlot(input.postId, input.slotId, input.personId);
  } catch (error) {
    throw toPlazaWriteFailure(error);
  }
  input.onAssigned();
  const path = response && typeof response.handoffReviewPath === "string" ? response.handoffReviewPath : undefined;
  return path ? { handoffReviewPath: path } : {};
}

export interface UsePlazaPostsInput {
  readonly actor: PlazaActor;
  /** 서버로 보낼 스튜디오 이름(표시 이름, 없으면 "작가 {id 앞 4자}"). */
  readonly studioName: string;
  readonly online: boolean;
}

export interface PlazaPostsApi {
  readonly resource: PlazaResource<readonly unknown[]>;
  /** 이 기기 항목(초안·보내는 중·실패)이 앞, 그다음 서버 모집(서버 순서). 시드·숨긴 것 제외, 예시 없음. */
  readonly posts: readonly PlazaPost[];
  /** 서버에서 온 모집만(머리 숫자용). */
  readonly serverPostCount: number;
  readonly reload: () => void;
  readonly post: (input: PlazaPostOpeningInput) => Promise<void>;
  readonly retry: (postId: string) => Promise<void>;
  readonly discard: (postId: string) => void;
  readonly hide: (postId: string) => void;
  readonly assign: (postId: string, slotId: string, personId: string) => Promise<{ handoffReviewPath?: string }>;
}

export function usePlazaPosts({ actor, studioName, online }: UsePlazaPostsInput): PlazaPostsApi {
  const [poller] = useState(() => new PlazaPoller(fetchParties, (data) => data.length === 0));
  const [outbox] = useState(() => new PlazaPostOutbox(poller.request));
  usePlazaPollerWiring(poller, POSTS_REFRESH_EVENTS);
  const resource = useSyncExternalStore(poller.subscribe, poller.getSnapshot, poller.getSnapshot);
  const box = useSyncExternalStore(outbox.subscribe, outbox.getSnapshot, outbox.getSnapshot);

  useEffect(
    () =>
      watchPlazaEvents((event) => {
        if (event.type === "plaza.party_created") outbox.notePartyCreated(event.payload, Date.now());
      }),
    [outbox],
  );

  const raw = resourceData(resource);
  const serverPosts = useMemo(() => adaptParties(raw ?? [], box.myPosts), [raw, box.myPosts]);

  useEffect(() => {
    outbox.settle(new Set(serverPosts.map((post) => post.postId)));
  }, [outbox, serverPosts]);

  const posts = useMemo(() => {
    const serverIds = new Set(serverPosts.map((post) => post.postId));
    const locals = box.locals
      .filter((local) => !local.serverPartyId || !serverIds.has(local.serverPartyId))
      .map(localPostToPlazaPost);
    return [...locals, ...serverPosts];
  }, [box.locals, serverPosts]);

  const userId = actor.userId;
  // 모집 서버가 한 번도 답하지 않은 채 실패 중이면 올리기는 이 기기 초안으로만 남긴다.
  const serverDown = resourceOkAt(resource) === null && (resource.kind === "error" || (resource.kind === "loading" && resource.retrying));
  const ctx = useMemo<PlazaPostContext>(() => ({ userId, studioName, online, serverDown }), [userId, studioName, online, serverDown]);

  const post = useCallback((input: PlazaPostOpeningInput) => outbox.post(input, ctx), [outbox, ctx]);
  const retry = useCallback((postId: string) => outbox.retry(postId, ctx), [outbox, ctx]);

  const assign = useCallback(
    (postId: string, slotId: string, personId: string) =>
      assignInMyPost({ serverPosts, postId, slotId, personId, userId, online, onAssigned: poller.request }),
    [serverPosts, userId, online, poller],
  );
  const discard = useCallback((postId: string) => outbox.discard(postId), [outbox]);
  const hide = useCallback((postId: string) => outbox.hide(postId), [outbox]);

  return {
    resource,
    posts,
    serverPostCount: serverPosts.length,
    reload: poller.request,
    post,
    retry,
    discard,
    hide,
    assign,
  };
}
