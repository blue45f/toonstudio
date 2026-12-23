import { MEMBERSHIP_PLAN_POLICIES, type MembershipPlanId } from "@toonstudio/contracts/membership-wallet";
import { ArrowDown, Check } from "lucide-react";

import { formatPolicyStorage } from "@/domains/marketing/pricing-workstyle-matcher";
import { defineBilingualText, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";

const PRICING_PLAN_ORDER = ["free", "creator", "pro", "team"] as const satisfies readonly MembershipPlanId[];

const COPY = {
  vesselsLabel: defineBilingualText("pricingVessels", "vesselsLabel", "등급별 저장공간", "Storage by tier"),
  betaTiers: defineBilingualText("pricingVessels", "betaTiers", "베타 등급", "Beta tiers"),
  regularPrices: defineBilingualText("pricingVessels", "regularPrices", "정식 요금 보기", "See regular pricing"),
  matchedTag: defineBilingualText("pricingVessels", "matchedTag", "내 작업에 맞음", "Fits your work"),
  freePrice: defineBilingualText("pricingVessels", "freePrice", "무료", "Free"),
  priceNotSet: defineBilingualText("pricingVessels", "priceNotSet", "요금 미정", "Price not set"),
} as const;

/** 같은 크기 그릇 안에 실제 저장공간 비율(최상위 등급 = 가득)만큼 물을 채운다. 눈금을 늘이거나 줄이지 않는다. */
function vesselFillRatio(storageBytes: number, maxStorageBytes: number): number {
  if (!(storageBytes > 0) || !(maxStorageBytes > 0)) return 0;
  return Math.min(1, storageBytes / maxStorageBytes);
}

/** 그릇 안쪽 높이(바닥 112에서 입구 24까지). */
const INNER_TOP = 24;
const INNER_BOTTOM = 112;
const JAR_PATH = "M22 14 H58 V22 Q72 30 72 48 V108 Q72 118 62 118 H18 Q8 118 8 108 V48 Q8 30 22 22 Z";

function Vessel({ planId, ratio }: { readonly planId: MembershipPlanId; readonly ratio: number }) {
  const clipId = `pricing-vessel-${planId}`;
  const height = (INNER_BOTTOM - INNER_TOP) * ratio;
  // 아주 적은 양도 바닥에 얇은 선으로는 보이게 한다(값을 키우지 않고 선 두께만 준다).
  const shown = ratio > 0 ? Math.max(height, 1.5) : 0;
  return (
    <svg viewBox="0 0 80 124" className="pricing-vessel__svg" aria-hidden="true">
      <defs>
        <clipPath id={clipId}>
          <path d={JAR_PATH} />
        </clipPath>
      </defs>
      <path d={JAR_PATH} className="pricing-vessel__glass" />
      <rect
        x="0"
        y={INNER_BOTTOM + 6 - shown}
        width="80"
        height={shown + 6}
        clipPath={`url(#${clipId})`}
        className="pricing-vessel__water"
      />
      <path d={JAR_PATH} className="pricing-vessel__rim" />
    </svg>
  );
}

const REGULAR_PRICES_ID = "business-plan-pricing";

/** 정식 요금 표는 접힌 묶음 안에 있다. 이동하기 전에 그 묶음을 펴서 빈 자리로 가지 않게 한다. */
function revealRegularPrices() {
  document.getElementById(REGULAR_PRICES_ID)?.closest("details")?.setAttribute("open", "");
}

/**
 * 요금제 첫 화면의 그림: 네 등급을 그릇 넷으로 나란히 세운다.
 * 물 높이 = 실제 저장공간 비율, 아래 숫자 = 실제 용량과 지금 가격.
 */
export function PricingVessels({ matchedPlanId }: { readonly matchedPlanId: MembershipPlanId }) {
  useBilingualI18nRevision();
  const t = useT();
  const rows = PRICING_PLAN_ORDER.map((id) => ({
    id,
    label: MEMBERSHIP_PLAN_POLICIES[id].label,
    storageBytes: Number(MEMBERSHIP_PLAN_POLICIES[id].entitlements["storage.bytes"]),
  }));
  const maxStorage = Math.max(...rows.map((row) => row.storageBytes), 1);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <span className="text-sm font-bold text-fg">{t(COPY.betaTiers)}</span>
        <a
          href={`#${REGULAR_PRICES_ID}`}
          onClick={revealRegularPrices}
          className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {t(COPY.regularPrices)}
          <ArrowDown size={14} aria-hidden="true" />
        </a>
      </div>
      <ul className="pricing-vessels" aria-label={t(COPY.vesselsLabel)} data-testid="pricing-vessels">
        {rows.map((row) => {
          const ratio = vesselFillRatio(row.storageBytes, maxStorage);
          const matched = row.id === matchedPlanId;
          return (
            <li
              key={row.id}
              className="pricing-vessel"
              data-plan-id={row.id}
              data-matched-plan={matched ? "true" : "false"}
              data-fill={ratio.toFixed(3)}
            >
              <Vessel planId={row.id} ratio={ratio} />
              <span className="pricing-vessel__storage">{formatPolicyStorage(row.storageBytes)}</span>
              <span className="pricing-vessel__name">{row.label}</span>
              <span className="pricing-vessel__price">{row.id === "free" ? t(COPY.freePrice) : t(COPY.priceNotSet)}</span>
              {matched ? (
                <span className="pricing-vessel__match" data-testid={`pricing-plan-matched-badge-${row.id}`}>
                  <Check size={14} strokeWidth={3} aria-hidden="true" />
                  {t(COPY.matchedTag)}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}
