import { useCallback, useEffect, useRef, useState } from "react";

import * as membershipWalletClient from "@/platform/membership-wallet-client";
import type {
  MembershipBillingModeView,
  MembershipOverview,
} from "@/platform/membership-wallet-client";

import {
  DEFAULT_KRW_PER_STUDIO_CREDIT,
  subscribeMembershipWalletSync,
} from "../models/market-credit-payment";

export interface MembershipStudioCreditsState {
  readonly loading: boolean;
  readonly error: boolean;
  readonly available: number | null;
  readonly remainingToday: number | null;
  readonly dailyLimit: number | null;
  readonly paidOperationsEnabled: boolean;
  readonly krwPerCredit: number;
  readonly refresh: () => void;
}

interface InternalStudioCreditsSnapshot {
  readonly ownerId: string | null;
  readonly loading: boolean;
  readonly error: boolean;
  readonly available: number | null;
  readonly remainingToday: number | null;
  readonly dailyLimit: number | null;
  readonly paidOperationsEnabled: boolean;
  readonly krwPerCredit: number;
}

const EMPTY_SNAPSHOT: InternalStudioCreditsSnapshot = {
  ownerId: null,
  loading: false,
  error: false,
  available: null,
  remainingToday: null,
  dailyLimit: null,
  paidOperationsEnabled: true,
  krwPerCredit: DEFAULT_KRW_PER_STUDIO_CREDIT,
};

function readNonNegativeFinite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function readPositiveFinite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function hasWalletClientMethod<K extends keyof typeof membershipWalletClient>(
  name: K,
): boolean {
  return (
    Object.prototype.hasOwnProperty.call(membershipWalletClient, name)
    && typeof membershipWalletClient[name] === "function"
  );
}

function extractOverviewCredits(overview: MembershipOverview | null | undefined): {
  readonly available: number | null;
  readonly remainingToday: number | null;
  readonly dailyLimit: number | null;
  readonly studioCreditsEnabled: boolean | null;
} {
  if (!overview || typeof overview !== "object") {
    return {
      available: null,
      remainingToday: null,
      dailyLimit: null,
      studioCreditsEnabled: null,
    };
  }
  const available = readNonNegativeFinite(overview.wallet?.studioCredits?.available);
  const remainingToday = readNonNegativeFinite(overview.creditCycle?.remainingToday);
  const dailyLimit = readNonNegativeFinite(overview.creditCycle?.dailyLimit);
  const studioCreditsEnabled =
    typeof overview.economy?.studioCreditsEnabled === "boolean"
      ? overview.economy.studioCreditsEnabled
      : null;
  return { available, remainingToday, dailyLimit, studioCreditsEnabled };
}

/**
 * 로그인 계정의 서버 정본 `studio_credits` 잔액·일일 한도·유료 운영 모드를 조회한다.
 * `syncMembershipWalletOverview()` 알림을 구독해 결제 직후 잔액을 즉시 갱신하며,
 * 부분 모의 객체나 네트워크 오류에도 안전하게 폴백한다.
 */
export function useMembershipStudioCredits(
  userId: string | null,
): MembershipStudioCreditsState {
  const [snapshot, setSnapshot] = useState<InternalStudioCreditsSnapshot>(() =>
    userId ? { ...EMPTY_SNAPSHOT, ownerId: userId, loading: true } : EMPTY_SNAPSHOT,
  );
  const generationRef = useRef(0);

  const load = useCallback(async () => {
    const generation = ++generationRef.current;
    if (!userId) {
      setSnapshot(EMPTY_SNAPSHOT);
      return;
    }

    setSnapshot((current) => ({
      ...(current.ownerId === userId ? current : EMPTY_SNAPSHOT),
      ownerId: userId,
      loading: true,
      error: false,
    }));

    const canReadOverview = hasWalletClientMethod("getMembershipOverview");
    const canReadBillingMode = hasWalletClientMethod("getMembershipBillingMode");

    const overviewPromise: Promise<MembershipOverview | null> = canReadOverview
      ? Promise.resolve(membershipWalletClient.getMembershipOverview())
      : Promise.resolve(null);
    const billingModePromise: Promise<MembershipBillingModeView | null> = canReadBillingMode
      ? Promise.resolve(membershipWalletClient.getMembershipBillingMode())
      : Promise.resolve(null);

    const [overviewResult, billingModeResult] = await Promise.allSettled([
      overviewPromise,
      billingModePromise,
    ]);
    if (generationRef.current !== generation) return;

    const overview = overviewResult.status === "fulfilled" ? overviewResult.value : null;
    const billingMode = billingModeResult.status === "fulfilled" ? billingModeResult.value : null;

    const parsed = extractOverviewCredits(overview);
    const krwPerCredit =
      readPositiveFinite(billingMode?.krwPerCredit) ?? DEFAULT_KRW_PER_STUDIO_CREDIT;
    const paidOperationsEnabled =
      typeof billingMode?.paidOperationsEnabled === "boolean"
        ? billingMode.paidOperationsEnabled
        : parsed.studioCreditsEnabled ?? true;
    const overviewFailed =
      overviewResult.status === "rejected"
      || (canReadOverview && parsed.available === null);

    setSnapshot({
      ownerId: userId,
      loading: false,
      error: paidOperationsEnabled && overviewFailed,
      available: parsed.available,
      remainingToday: parsed.remainingToday,
      dailyLimit: parsed.dailyLimit,
      paidOperationsEnabled,
      krwPerCredit,
    });
  }, [userId]);

  useEffect(() => {
    void load();
    return () => {
      generationRef.current += 1;
    };
  }, [load]);

  useEffect(() => {
    if (!userId) return;
    return subscribeMembershipWalletSync((overview) => {
      const parsed = extractOverviewCredits(overview);
      if (parsed.available !== null) {
        setSnapshot((current) => {
          if (current.ownerId !== userId) return current;
          return {
            ...current,
            loading: false,
            error: false,
            available: parsed.available,
            remainingToday: parsed.remainingToday ?? current.remainingToday,
            dailyLimit: parsed.dailyLimit ?? current.dailyLimit,
          };
        });
        return;
      }
      if (overview === undefined) {
        void load();
      }
    });
  }, [load, userId]);

  const refresh = useCallback(() => {
    void load();
  }, [load]);

  if (!userId) {
    return {
      loading: false,
      error: false,
      available: null,
      remainingToday: null,
      dailyLimit: null,
      paidOperationsEnabled: true,
      krwPerCredit: DEFAULT_KRW_PER_STUDIO_CREDIT,
      refresh,
    };
  }

  const activeSnapshot =
    snapshot.ownerId === userId
      ? snapshot
      : { ...EMPTY_SNAPSHOT, ownerId: userId, loading: true };

  return {
    loading: activeSnapshot.loading,
    error: activeSnapshot.error,
    available: activeSnapshot.available,
    remainingToday: activeSnapshot.remainingToday,
    dailyLimit: activeSnapshot.dailyLimit,
    paidOperationsEnabled: activeSnapshot.paidOperationsEnabled,
    krwPerCredit: activeSnapshot.krwPerCredit,
    refresh,
  };
}
