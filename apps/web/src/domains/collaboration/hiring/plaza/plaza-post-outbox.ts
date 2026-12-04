/**
 * 모집 올리기의 보내는 쪽(이 기기 값). React 밖 객체라 가짜 타이머로 시험한다.
 *
 * - 12초가 지나도 응답이 없으면 표시만 `slow`로 바꾼다. 요청은 끊지 않고 끝까지 기다린다(서버에 중복을 막는 키가 없어
 *   다시 보내기를 주면 같은 모집이 둘이 된다). 실패는 요청이 실제로 거절됐을 때만.
 * - 늦은 성공은 응답 또는 스트림 `plaza.party_created`(같은 제목 + 보낸 뒤 90초 안)로 서버 레코드에 묶는다.
 * - 손님·서버 응답 없음이면 서버를 부르지 않고 이 기기 초안으로 남긴다(provenance local + sync synced).
 */

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";

import { readMyPosts, upsertMyPost } from "./plaza-local-store";
import { SERVER_DEFAULTS } from "./plaza-provenance";
import type { PlazaMyPostRecord, PlazaPost, PlazaPostOpeningInput, PlazaWriteError, SyncState } from "./plaza-types";
import { PlazaWriteFailure, toPlazaWriteFailure } from "./plaza-write-errors";

export const SLOW_AFTER_MS = 12_000;
export const LATE_MATCH_WINDOW_MS = 90_000;

export interface PlazaLocalPost {
  readonly localId: string;
  readonly input: PlazaPostOpeningInput;
  readonly sync: SyncState;
  readonly error?: PlazaWriteError;
  /** 서버가 준 partyId. 서버 목록에 나타나면 이 항목은 빠진다. */
  readonly serverPartyId?: string;
  readonly sentAtMs?: number;
}

export interface PlazaOutboxState {
  readonly locals: readonly PlazaLocalPost[];
  readonly myPosts: readonly PlazaMyPostRecord[];
}

export interface PlazaPostContext {
  readonly userId: string | null;
  /** 서버로 보낼 스튜디오 이름(올리는 사람의 표시 이름). */
  readonly studioName: string;
  readonly online: boolean;
  /** 광장 서버가 응답하지 않는 상태면 이 기기 초안으로만 남긴다. */
  readonly serverDown: boolean;
}

export class PlazaPostOutbox {
  private state: PlazaOutboxState = { locals: [], myPosts: readMyPosts() };
  private readonly listeners = new Set<() => void>();
  private seq = 0;

  constructor(private readonly onServerChanged: () => void) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): PlazaOutboxState => this.state;

  private set(next: Partial<PlazaOutboxState>): void {
    this.state = { ...this.state, ...next };
    for (const listener of this.listeners) listener();
  }

  private patchLocal(localId: string, patch: Partial<PlazaLocalPost>): void {
    this.set({ locals: this.state.locals.map((local) => (local.localId === localId ? { ...local, ...patch } : local)) });
  }

  private find(localId: string): PlazaLocalPost | undefined {
    return this.state.locals.find((local) => local.localId === localId);
  }

  /** 서버 레코드에 묶는다: 이 기기 '내 모집' 기록을 남기고 목록을 다시 불러오게 한다. */
  private bind(localId: string, partyId: string): void {
    const local = this.find(localId);
    if (!local || local.serverPartyId) return;
    const collabId = local.input.collaborationPostId?.trim() || undefined;
    this.set({
      myPosts: upsertMyPost({
        partyId,
        genre: local.input.genre,
        hidden: false,
        ...(collabId ? { collaborationPostId: collabId } : {}),
      }),
    });
    this.patchLocal(localId, { serverPartyId: partyId, sync: "pending", error: undefined });
    this.onServerChanged();
  }

  async post(input: PlazaPostOpeningInput, ctx: PlazaPostContext): Promise<void> {
    this.seq += 1;
    const localId = `local-post-${this.seq}`;
    this.set({ locals: [{ localId, input, sync: "synced" }, ...this.state.locals] });
    if (!ctx.userId || ctx.serverDown) return; // 이 기기 초안
    await this.send(localId, ctx);
  }

  /** 실패했거나 초안인 모집을 다시 보낸다(같은 입력). */
  async retry(localId: string, ctx: PlazaPostContext): Promise<void> {
    const local = this.find(localId);
    if (!local || local.serverPartyId || local.sync === "pending" || local.sync === "slow") return;
    await this.send(localId, ctx);
  }

  discard(localId: string): void {
    this.set({ locals: this.state.locals.filter((local) => local.localId !== localId) });
  }

  /** 이 기기 목록에서만 숨긴다(서버 삭제가 아니다). 내 모집 기록이 있는 것만. */
  hide(postId: string): void {
    if (this.find(postId)) {
      this.discard(postId);
      return;
    }
    const record = this.state.myPosts.find((rec) => rec.partyId === postId);
    if (!record) return;
    this.set({ myPosts: upsertMyPost({ ...record, hidden: true }) });
  }

  /** 스트림 `plaza.party_created`: 응답보다 먼저 온 늦은 성공을 묶는다. */
  notePartyCreated(payload: Readonly<Record<string, unknown>>, nowMs: number): void {
    const partyId = typeof payload.partyId === "string" ? payload.partyId : null;
    const title = typeof payload.title === "string" ? payload.title.trim() : null;
    if (!partyId || !title) return;
    const match = this.state.locals.find(
      (local) =>
        !local.serverPartyId
        && (local.sync === "pending" || local.sync === "slow")
        && local.input.title.trim() === title
        && local.sentAtMs !== undefined
        && nowMs - local.sentAtMs <= LATE_MATCH_WINDOW_MS,
    );
    if (match) this.bind(match.localId, partyId);
  }

  /** 서버 목록에 나타난 묶인 항목을 뺀다. */
  settle(serverIds: ReadonlySet<string>): void {
    const keep = this.state.locals.filter((local) => !local.serverPartyId || !serverIds.has(local.serverPartyId));
    if (keep.length !== this.state.locals.length) this.set({ locals: keep });
  }

  private async send(localId: string, ctx: PlazaPostContext): Promise<void> {
    const local = this.find(localId);
    if (!local) return;
    const title = local.input.title.trim();
    if (title.length < SERVER_DEFAULTS.partyTitleMinLength || local.input.budgetPerCutKrw < SERVER_DEFAULTS.partyMinBudgetKrw) {
      this.patchLocal(localId, { sync: "failed", error: "rejected" });
      throw new PlazaWriteFailure("rejected");
    }
    if (!ctx.online) {
      this.patchLocal(localId, { sync: "failed", error: "offline" });
      throw new PlazaWriteFailure("offline");
    }
    this.patchLocal(localId, { sync: "pending", error: undefined, sentAtMs: Date.now() });
    const slowTimer = globalThis.setTimeout(() => {
      const current = this.find(localId);
      if (current && current.sync === "pending" && !current.serverPartyId) this.patchLocal(localId, { sync: "slow" });
    }, SLOW_AFTER_MS);
    try {
      const collabId = local.input.collaborationPostId?.trim() || undefined;
      const response = await studioEcosystemClient.createPlazaParty({
        title,
        studioName: ctx.studioName,
        genre: local.input.genre ?? "",
        roleCode: local.input.roleCode,
        budgetPerCutKrw: Math.round(local.input.budgetPerCutKrw),
        urgent: local.input.urgent,
        ...(collabId ? { collaborationPostId: collabId } : {}),
      });
      if (typeof response?.partyId !== "string" || response.partyId.length === 0) throw new PlazaWriteFailure("server");
      this.bind(localId, response.partyId);
    } catch (error) {
      // 스트림으로 이미 성공이 확인됐다면 실패로 바꾸지 않는다.
      if (this.find(localId)?.serverPartyId) return;
      const failure = toPlazaWriteFailure(error);
      this.patchLocal(localId, { sync: "failed", error: failure.code });
      throw failure;
    } finally {
      globalThis.clearTimeout(slowTimer);
    }
  }
}

/**
 * 이 기기 항목 → 화면 모집. 서버에 묶였지만 목록 재조회 전이면 postId는 서버 id, 상태는 '보내는 중'으로 둔다
 * (서버 자리 id를 아직 몰라 자리에 넣기를 열지 않는다 — provenance local).
 * 초안 = provenance local + sync synced(서버를 부르지 않았다).
 */
export function localPostToPlazaPost(local: PlazaLocalPost): PlazaPost {
  const bound = local.serverPartyId;
  const collabId = local.input.collaborationPostId?.trim() || undefined;
  return {
    postId: bound ?? local.localId,
    provenance: "local",
    sync: local.sync,
    mine: true,
    title: local.input.title.trim(),
    studioName: null,
    genre: local.input.genre,
    slots: [
      {
        slotId: `${local.localId}-slot`,
        roleCode: local.input.roleCode,
        requiredCount: 1,
        filledIds: [],
        budgetPerCutKrw: local.input.budgetPerCutKrw,
        urgent: local.input.urgent,
      },
    ],
    ...(collabId ? { collaborationPostId: collabId } : {}),
    ...(local.error ? { error: local.error } : {}),
  };
}
