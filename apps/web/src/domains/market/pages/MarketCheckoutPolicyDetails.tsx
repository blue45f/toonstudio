import { CreditCard, FileText, ListChecks, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";

import type { MarketplaceCommerceQuote } from "@toonstudio/contracts/commerce";

import { MarketDetailFold } from "../components/MarketDetailFold";
import { paymentMethodLabel } from "../models/market-quote";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface MarketCheckoutLicenseMeta {
  readonly label: string;
  readonly summary: string;
}

export interface MarketCheckoutPolicyDetailsProps {
  readonly license: MarketCheckoutLicenseMeta | null;
  readonly quote: MarketplaceCommerceQuote;
  readonly children: ReactNode;
}

/** 이용 조건·운영 정책·결제수단·받는 순서. 이름만으로 값이 읽히고, 누르면 전문이 펴진다. */
export function MarketCheckoutPolicyDetails({
  license,
  quote,
  children,
}: MarketCheckoutPolicyDetailsProps) {
  const t = useBilingual("MarketCheckoutPage");
  const modeLabel = quote.operationMode === "free" ? t("무료", "Free") : t("유료", "Paid");

  return (
    <div className="market-pay__folds">
      {license ? (
        <MarketDetailFold icon={ShieldCheck} title={t(`이용 라이선스 · ${license.label}`, `License · ${license.label}`)}>
          <p>{license.summary}</p>
        </MarketDetailFold>
      ) : null}
      <MarketDetailFold icon={FileText} title={t(`현재 운영 정책 · ${modeLabel}`, `Current operation policy · ${modeLabel}`)}>
        <p>{quote.policyNotice}</p>
      </MarketDetailFold>
      {quote.checkoutRequired ? (
        <MarketDetailFold icon={CreditCard} title={t(`지원 결제수단 · ${quote.paymentMethods.length}종`, `Supported payment methods · ${quote.paymentMethods.length}`)}>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold text-fg">
            {quote.paymentMethods.map((method) => <li key={method}>{paymentMethodLabel(method, t)}</li>)}
          </ul>
          <p>
            {t(
              "실제 표시되는 간편결제는 PG 계약, 브라우저·기기, 카드사 지원 여부에 따라 달라질 수 있어요.",
              "The express payment options actually shown may vary depending on the PG contract, browser/device, and card issuer support.",
            )}
          </p>
        </MarketDetailFold>
      ) : null}
      <MarketDetailFold icon={ListChecks} title={t("받는 순서", "How it works")}>{children}</MarketDetailFold>
    </div>
  );
}
