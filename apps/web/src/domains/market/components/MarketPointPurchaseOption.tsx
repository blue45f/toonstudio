/**
 * 마켓 구매 모달·체크아웃의 서버 정본 스튜디오 크레딧 결제 옵션.
 *
 * 가격(10원 = 1 C, 서버 billing-mode 기준)·잔액·일일 한도는 모두 서버
 * `/membership/overview`와 `/membership/billing-mode`를 정본으로 표시한다.
 * 실제 결제와 내 소재 보관 동기화 사가는 호출자(MarketAcquisitionModal /
 * useMarketCheckoutPoints)가 수행한다.
 */

import { Coins } from "lucide-react";
import { Link } from "react-router-dom";

import { useMembershipStudioCredits } from "../hooks/use-membership-studio-credits";
import { creditPriceForKrw } from "../models/market-credit-payment";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useApp } from "@/shared/lib/store";

interface MarketPointPurchaseOptionProps {
  resourceId: string;
  resourceName: string;
  krwAmount: number;
  agreed: boolean;
  submitting: boolean;
  onPurchase: () => void;
  onVerifyAcquisition?: () => void;
  serverCreditCharged?: boolean;
  nativePurchaseUnavailable?: boolean;
}

export function MarketPointPurchaseOption({
  resourceName,
  krwAmount,
  agreed,
  submitting,
  onPurchase,
  onVerifyAcquisition,
  serverCreditCharged = false,
  nativePurchaseUnavailable = false,
}: MarketPointPurchaseOptionProps) {
  const userId = useApp((state) => state.userId);
  const {
    loading,
    error,
    available,
    remainingToday,
    paidOperationsEnabled,
    krwPerCredit,
    refresh,
  } = useMembershipStudioCredits(userId);
  const creditPrice = creditPriceForKrw(krwAmount, krwPerCredit);

  if (creditPrice <= 0 && !serverCreditCharged) return null;

  const dailyLimitExceeded =
    available !== null
    && available >= creditPrice
    && remainingToday !== null
    && remainingToday < creditPrice;
  const insufficientBalance = available !== null && available < creditPrice;

  return (
    <div className="space-y-2 rounded-xl border border-accent/40 bg-accent/10 p-3.5 [word-break:keep-all]">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-fg">
        <Coins className="size-4 text-accent" aria-hidden="true" />
        <span>
          {serverCreditCharged
            ? "스튜디오 크레딧 결제 완료"
            : nativePurchaseUnavailable
              ? "스튜디오 크레딧 결제 일시 중단"
              : "스튜디오 크레딧으로도 살 수 있어요"}
        </span>
      </p>
      <p className="text-xs leading-relaxed text-fg-2 tabular-nums">
        {resourceName}
        {serverCreditCharged ? "" : ` · ${creditPrice.toLocaleString("ko-KR")} C`}
        {userId && available !== null
          ? ` · 내 스튜디오 크레딧 ${available.toLocaleString("ko-KR")} C`
          : ""}
        {userId && remainingToday !== null
          ? ` · 오늘 남은 한도 ${remainingToday.toLocaleString("ko-KR")} C`
          : ""}
      </p>
      {serverCreditCharged && userId ? (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-fg">
            크레딧 결제는 완료됐지만 내 소재 보관 확정이 아직 끝나지 않았어요. 추가 결제 없이 보관 상태만 다시 확인해요.
          </p>
          {onVerifyAcquisition ? (
            <button
              type="button"
              onClick={onVerifyAcquisition}
              disabled={submitting}
              aria-busy={submitting || undefined}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
            >
              내 소재 보관 확인
            </button>
          ) : null}
        </div>
      ) : nativePurchaseUnavailable ? (
        <p role="status" className="text-xs leading-relaxed text-fg-2">
          현재 결제 정산 전환 준비 중이라 유료 크레딧 결제를 잠시 닫아 두었어요.
        </p>
      ) : !userId ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-fg-3">스튜디오 크레딧은 로그인 후 이용할 수 있어요.</p>
          <button
            type="button"
            onClick={() =>
              requestAuthModalOpen({
                reason: "protected-action",
                source: "market-point-purchase",
                mode: "login",
              })
            }
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
          >
            로그인하고 크레딧 쓰기
          </button>
        </div>
      ) : !paidOperationsEnabled ? (
        <p role="status" className="text-xs leading-relaxed text-fg-2">
          현재 크레딧 유료 결제가 비활성화되어 있어요.
        </p>
      ) : loading && available === null ? (
        <p role="status" className="text-xs text-fg-2">
          스튜디오 크레딧 잔액을 확인하고 있어요…
        </p>
      ) : error || available === null ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs leading-relaxed text-fg-2">
            스튜디오 크레딧 잔액을 불러오지 못했어요.
          </p>
          <button
            type="button"
            onClick={refresh}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
          >
            잔액 다시 확인
          </button>
        </div>
      ) : insufficientBalance ? (
        <div className="space-y-2">
          <p className="text-xs leading-relaxed text-fg-2 tabular-nums">
            스튜디오 크레딧이 {(creditPrice - available).toLocaleString("ko-KR")} C 부족해요.
          </p>
          <Link
            to="/account/membership"
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
          >
            크레딧·멤버십 확인
          </Link>
        </div>
      ) : dailyLimitExceeded ? (
        <div className="space-y-2">
          <p className="text-xs leading-relaxed text-fg-2 tabular-nums">
            오늘 사용할 수 있는 크레딧 한도({remainingToday.toLocaleString("ko-KR")} C)를 넘어요.
          </p>
          <Link
            to="/account/membership"
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
          >
            크레딧 한도 확인
          </Link>
        </div>
      ) : (
        <button
          type="button"
          onClick={onPurchase}
          disabled={!agreed || submitting}
          aria-busy={submitting || undefined}
          title={!agreed ? "라이선스와 출처 조건을 확인하면 스튜디오 크레딧으로 살 수 있어요." : undefined}
          className={buttonClass({
            variant: "solid",
            size: "sm",
            className: "min-h-11 gap-2 tabular-nums disabled:opacity-40",
          })}
        >
          <Coins className="size-4" aria-hidden="true" />
          <span>
            {submitting
              ? "스튜디오 크레딧으로 결제 중…"
              : `스튜디오 크레딧 ${creditPrice.toLocaleString("ko-KR")} C로 구매`}
          </span>
        </button>
      )}
    </div>
  );
}
