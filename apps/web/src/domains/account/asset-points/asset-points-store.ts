/**
 * 에셋 포인트 지갑 스토어 — 로컬-퍼스트 원장 보관소.
 *
 * 게스트-퍼스트 정책:
 * - 원장은 이 브라우저(IndexedDB)에 먼저 쌓인다. 적립·사용 판정은 전부
 *   순수 로직(asset-points-ledger)이 하고, 스토어는 이벤트를 붙이기만 한다.
 *   (구 localStorage 원장은 첫 읽기에 IndexedDB로 이관된다.)
 * - 실제 적립 트리거는 로그인 사용자에게만 연결한다(asset-points-triggers).
 *   게스트가 지갑을 열면 로그인 유도를 보여준다.
 * - 서버 지갑 계약이 완성되면 이 스토어의 이벤트를 서버 원장과 맞바꾸는
 *   어댑터만 교체한다(asset-points-api의 계약 지점 참고).
 */

import { create } from "zustand";
import { persist } from "zustand/middleware";

import { idbJsonStorage } from "@/shared/lib/idb-json-storage";
import { useApp } from "@/shared/lib/store";

import {
  assetPointEarnRule,
} from "./asset-points-policy";
import {
  assetPointEventsForOwner,
  computeBalance,
  createEarnEvent,
  createSpendEvent,
  createSpendRefundEvent,
  evaluateEarn,
  evaluateSpend,
  type AssetPointEvent,
  type EarnRejection,
  type SpendRejection,
} from "./asset-points-ledger";

/** 지갑 원장이 저장되는 스토리지 키(IndexedDB 정본). 다른 도메인이 같은 지갑을 참조할 때 이 상수를 쓴다. */
export const ASSET_POINTS_STORAGE_KEY = "toonstudio-asset-points-v1";
const STORAGE_KEY = ASSET_POINTS_STORAGE_KEY;
const MAX_EVENTS = 1000;

export type EarnResult =
  | { readonly granted: true; readonly points: number }
  | { readonly granted: false; readonly reason: EarnRejection | "unknown-rule" };

export type SpendResult =
  | { readonly ok: true; readonly eventId: string }
  | { readonly ok: false; readonly reason: SpendRejection };

interface ResourceSpendInput {
  readonly resourceId: string;
  readonly resourceName: string;
  readonly pointPrice: number;
  readonly now?: Date;
}

type RefundableSpendResult =
  | { readonly ok: true; readonly eventId: string; readonly refund: (now?: Date) => boolean }
  | { readonly ok: false; readonly reason: SpendRejection };

interface AssetPointsState {
  readonly events: readonly AssetPointEvent[];
  readonly nextSeq: number;

  earn: (activityKey: string, sourceRef: string, now?: Date) => EarnResult;
  spendForResource: (input: ResourceSpendInput) => SpendResult;
  /** 비동기 구매 실패 시 계정이 바뀌어도 방금 발행한 차감만 되돌리는 메모리 영수증. */
  spendForResourceWithRefund: (input: ResourceSpendInput) => RefundableSpendResult;
  /** 구매 확정이 실패했을 때 spend를 되돌린다. 이미 환불했으면 false. */
  refundSpend: (spendEventId: string, now?: Date) => boolean;
  /** 소유자 개념 도입 전의 미귀속 레거시 이벤트를 현재 계정 소유로 확정한다. */
  claimUnownedEvents: (ownerId: string) => void;
  resetForTests: () => void;
}

/** 현재 세션 계정 ID. 게스트면 null. */
function currentOwnerId(): string | null {
  return useApp.getState().userId ?? null;
}

/**
 * 액션 실행 전 원장을 현재 계정 범위로 확정한다.
 * 미귀속(레거시) 이벤트는 로그인 계정이 있으면 그 계정 소유로 claim 하고,
 * 판정·표시는 자기 소유 이벤트로만 한다 — 다른 계정의 잔액으로 적립 중복을
 * 판정하거나 남의 포인트를 소비하는 혼선을 막기 위해서다.
 */
function claimAndScope(
  events: readonly AssetPointEvent[],
  ownerId: string | null,
): { claimed: readonly AssetPointEvent[]; scoped: AssetPointEvent[] } {
  const claimed = ownerId && events.some((event) => event.ownerId === undefined)
    ? events.map((event) => (event.ownerId === undefined ? { ...event, ownerId } : event))
    : events;
  return { claimed, scoped: assetPointEventsForOwner(claimed, ownerId) };
}

function nextEventId(seq: number): string {
  return `ape_${seq.toString().padStart(6, "0")}`;
}

function trimEvents(events: readonly AssetPointEvent[]): AssetPointEvent[] {
  return events.length > MAX_EVENTS ? events.slice(events.length - MAX_EVENTS) : [...events];
}

export const useAssetPointsStore = create<AssetPointsState>()(
  persist(
    (set, get) => ({
      events: [],
      nextSeq: 1,

      earn: (activityKey, sourceRef, now = new Date()) => {
        const rule = assetPointEarnRule(activityKey);
        if (!rule) return { granted: false, reason: "unknown-rule" };
        const state = get();
        const ownerId = currentOwnerId();
        const { claimed, scoped } = claimAndScope(state.events, ownerId);
        const evaluation = evaluateEarn(scoped, rule, sourceRef, now);
        if (!evaluation.ok) {
          if (claimed !== state.events) set({ events: claimed });
          return { granted: false, reason: evaluation.reason };
        }
        const event = createEarnEvent({
          id: nextEventId(state.nextSeq),
          rule,
          sourceRef,
          now,
          ownerId: ownerId ?? undefined,
        });
        set({
          events: trimEvents([...claimed, event]),
          nextSeq: state.nextSeq + 1,
        });
        return { granted: true, points: rule.points };
      },

      spendForResource: ({ resourceId, resourceName, pointPrice, now = new Date() }) => {
        const state = get();
        const ownerId = currentOwnerId();
        const { claimed, scoped } = claimAndScope(state.events, ownerId);
        const evaluation = evaluateSpend(scoped, resourceId, pointPrice, now);
        if (!evaluation.ok) {
          if (claimed !== state.events) set({ events: claimed });
          return { ok: false, reason: evaluation.reason };
        }
        const event = createSpendEvent({
          id: nextEventId(state.nextSeq),
          resourceId,
          resourceName,
          pointPrice,
          now,
          ownerId: ownerId ?? undefined,
        });
        set({
          events: trimEvents([...claimed, event]),
          nextSeq: state.nextSeq + 1,
        });
        return { ok: true, eventId: event.id };
      },

      spendForResourceWithRefund: (input) => {
        const ownerId = currentOwnerId();
        const now = input.now ?? new Date();
        const result = get().spendForResource({ ...input, now });
        if (!result.ok) return result;
        const issued = createSpendEvent({
          id: result.eventId,
          resourceId: input.resourceId,
          resourceName: input.resourceName,
          pointPrice: input.pointPrice,
          now,
          ownerId: ownerId ?? undefined,
        });
        // 호출자가 소유자·금액을 다시 지정할 수 없다. 저장된 차감의 내용도 대조한다.
        return {
          ...result,
          refund: (refundedAt = new Date()) => {
            const state = get();
            const spend = state.events.find((event) =>
              event.id === issued.id && event.kind === "spend"
              && event.ownerId === issued.ownerId && event.amount === issued.amount
              && event.resourceId === issued.resourceId && event.resourceName === issued.resourceName
              && event.occurredAt === issued.occurredAt,
            );
            if (!spend || state.events.some((event) =>
              event.kind === "spend_refund" && event.spendEventId === issued.id
              && event.ownerId === issued.ownerId,
            )) return false;
            const refund = createSpendRefundEvent({
              id: nextEventId(state.nextSeq),
              spend,
              now: refundedAt,
            });
            set({ events: trimEvents([...state.events, refund]), nextSeq: state.nextSeq + 1 });
            return true;
          },
        };
      },

      refundSpend: (spendEventId, now = new Date()) => {
        const state = get();
        const ownerId = currentOwnerId();
        const { claimed, scoped } = claimAndScope(state.events, ownerId);
        const spend = scoped.find(
          (event) => event.id === spendEventId && event.kind === "spend",
        );
        if (!spend) return false;
        const alreadyRefunded = scoped.some(
          (event) => event.kind === "spend_refund" && event.spendEventId === spendEventId,
        );
        if (alreadyRefunded) return false;
        const event = createSpendRefundEvent({
          id: nextEventId(state.nextSeq),
          spend,
          now,
        });
        set({
          events: trimEvents([...claimed, event]),
          nextSeq: state.nextSeq + 1,
        });
        return true;
      },

      claimUnownedEvents: (ownerId) => {
        const state = get();
        if (!state.events.some((event) => event.ownerId === undefined)) return;
        set({
          events: state.events.map((event) =>
            event.ownerId === undefined ? { ...event, ownerId } : event,
          ),
        });
      },

      resetForTests: () => set({ events: [], nextSeq: 1 }),
    }),
    {
      name: STORAGE_KEY,
      // 원장 스냅샷은 IndexedDB가 정본이다 (구 localStorage 값은 첫 읽기에 이관).
      storage: idbJsonStorage,
      partialize: (state) => ({ events: state.events, nextSeq: state.nextSeq }),
    },
  ),
);

/**
 * React 밖(다른 도메인의 스토어·로직)에서 현재 잔액을 읽는 헬퍼.
 * 화면에서는 useAssetPointsStore 훅으로 구독하고, 일회성 판정에는 이 함수를 쓴다.
 */
export function readAssetPointBalance(now: Date = new Date()): number {
  const events = useAssetPointsStore.getState().events;
  return computeBalance(assetPointEventsForOwner(events, currentOwnerId()), now);
}

/** 현재 세션 계정에게 보이는 원장 이벤트만 추린 스냅샷 (React 밖 판정용). */
export function readCurrentOwnerAssetPointEvents(): AssetPointEvent[] {
  return assetPointEventsForOwner(useAssetPointsStore.getState().events, currentOwnerId());
}

/** 현재 세션 계정에게 보이는 원장 이벤트 구독 훅 (표시용). */
export function useCurrentOwnerAssetPointEvents(): readonly AssetPointEvent[] {
  const events = useAssetPointsStore((state) => state.events);
  const userId = useApp((state) => state.userId);
  return assetPointEventsForOwner(events, userId ?? null);
}
