import { ChevronDown, CreditCard, FileText, ShieldCheck } from "lucide-react";

import type { MarketplaceCommerceQuote } from "@toonstudio/contracts/commerce";

import { paymentMethodLabel } from "../models/market-quote";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface MarketCheckoutLicenseMeta {
  readonly label: string;
  readonly summary: string;
}

export interface MarketCheckoutPolicyDetailsProps {
  readonly license: MarketCheckoutLicenseMeta | null;
  readonly quote: MarketplaceCommerceQuote;
}

const SUMMARY_CLASS =
  "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 py-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/**
 * 마켓 결제 화면의 라이선스·운영 정책·지원 결제수단 상세 안내를
 * 기본 접힘 <details>로 분리해 결제 핵심 행동에 집중하게 한다.
 */
export function MarketCheckoutPolicyDetails({
  license,
  quote,
}: MarketCheckoutPolicyDetailsProps) {
  const t = useBilingual("MarketCheckoutPage");
  const modeLabel = quote.operationMode === "free" ? t("무료", "Free") : t("유료", "Paid");

  return (
    <div className="space-y-2.5 [word-break:keep-all]">
      {license ? (
        <details className="group rounded-xl border border-line bg-panel">
          <summary className={SUMMARY_CLASS}>
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <ShieldCheck className="size-3.5 shrink-0 text-good" aria-hidden="true" />
              <span className="truncate">
                {t(`이용 라이선스 · ${license.label}`, `License · ${license.label}`)}
              </span>
            </span>
            <ChevronDown
              size={15}
              aria-hidden="true"
              className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="space-y-1 border-t border-line/70 px-4 py-3 text-xs text-fg-2">
            <p className="m-0 font-semibold text-fg">{license.label}</p>
            <p className="m-0 leading-relaxed text-fg-3">{license.summary}</p>
          </div>
        </details>
      ) : null}

      <details className="group rounded-xl border border-accent/25 bg-accent/5">
        <summary className={SUMMARY_CLASS}>
          <span className="inline-flex min-w-0 items-center gap-1.5 text-fg">
            <FileText className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span className="truncate">
              {t(`현재 운영 정책 · ${modeLabel}`, `Current operation policy · ${modeLabel}`)}
            </span>
          </span>
          <ChevronDown
            size={15}
            aria-hidden="true"
            className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="space-y-1 border-t border-accent/20 px-4 py-3 text-xs">
          <p className="m-0 font-semibold text-fg">
            {t("현재 운영 정책", "Current operation policy")} · {modeLabel}
          </p>
          <p className="m-0 leading-relaxed text-fg-2">{quote.policyNotice}</p>
        </div>
      </details>

      {quote.checkoutRequired ? (
        <details className="group rounded-xl border border-line bg-panel">
          <summary className={SUMMARY_CLASS}>
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <CreditCard className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
              <span className="truncate tabular-nums">
                {t(
                  `지원 결제수단 · ${quote.paymentMethods.length}종`,
                  `Supported payment methods · ${quote.paymentMethods.length}`,
                )}
              </span>
            </span>
            <ChevronDown
              size={15}
              aria-hidden="true"
              className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="space-y-2 border-t border-line/70 px-4 py-3 text-xs">
            <div className="flex flex-wrap gap-1.5">
              {quote.paymentMethods.map((method) => (
                <span
                  key={method}
                  className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-medium text-fg-2"
                >
                  {paymentMethodLabel(method, t)}
                </span>
              ))}
            </div>
            <p className="m-0 leading-relaxed text-fg-3">
              {t(
                "실제 표시되는 간편결제는 PG 계약, 브라우저·기기, 카드사 지원 여부에 따라 달라질 수 있어요.",
                "The express payment options actually shown may vary depending on the PG contract, browser/device, and card issuer support.",
              )}
            </p>
          </div>
        </details>
      ) : null}
    </div>
  );
}
