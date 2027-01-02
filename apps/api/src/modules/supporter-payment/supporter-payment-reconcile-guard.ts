/**
 * 후원 결제 reconcile 단조 가드 — 느린 웹훅/조회가 오래된 스냅샷으로
 * 최신 상태(특히 취소 완료)를 되돌리지 않게 한다.
 */

const TERMINAL_STATUSES = new Set(["CANCELED", "ABORTED", "EXPIRED"]);

const STATUS_RANK: Readonly<Record<string, number>> = {
  READY: 0,
  IN_PROGRESS: 1,
  WAITING_FOR_DEPOSIT: 2,
  DONE: 3,
  PARTIAL_CANCELED: 4,
  CANCELED: 5,
  ABORTED: 5,
  EXPIRED: 5,
};

export function supporterStatusRank(status: string): number {
  return STATUS_RANK[status] ?? 0;
}

/**
 * 들어온 공급자 스냅샷을 현재 행에 적용해도 되는지 판정한다.
 * - 종료 상태인 현재 행은 같은 종료 상태로만 갱신할 수 있다.
 * - 상태 순위가 뒤로 가는 스냅샷은 오래된 것으로 본다.
 * - 잔액은 늘어나지 않는다(부분 취소로만 줄어든다). 단, 승인 전
 *   잔액 0에서 승인 후 전액으로 늘어나는 경우는 허용한다.
 */
export function canApplySupporterSnapshot(
  current: { readonly providerStatus: string; readonly balanceAmount: number },
  incoming: { readonly status: string; readonly balanceAmount: number },
): boolean {
  if (
    TERMINAL_STATUSES.has(current.providerStatus)
    && current.providerStatus !== incoming.status
  ) {
    return false;
  }
  if (supporterStatusRank(incoming.status) < supporterStatusRank(current.providerStatus)) {
    return false;
  }
  if (
    current.balanceAmount > 0
    && incoming.balanceAmount > current.balanceAmount
    && supporterStatusRank(current.providerStatus) >= supporterStatusRank("DONE")
  ) {
    return false;
  }
  return true;
}
