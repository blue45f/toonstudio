import { useState } from "react";

import {
  COMMERCIAL_FREE_INFRA_CATALOG,
  HONEST_ARCHITECTURE_BOUNDARIES,
  ONPOD_CREDIT_BURST_ONLY_WORKLOADS,
  type BillingSafetyTier,
} from "./commercial-free-infra-catalog";
import { BILLING_BADGE_LABELS_KO } from "./studio-infra-architecture-diagrams";
import { INFRA_FOLD_ICONS } from "./studio-infra-map";
import { StudioInfraFold } from "./StudioInfraFold";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type SafetyFilter = "all" | BillingSafetyTier;

const SAFETY_FILTERS: readonly { readonly id: SafetyFilter; readonly labelKo: string }[] = [
  { id: "all", labelKo: "전체 공급자" },
  { id: "hard-cap-free", labelKo: "무카드 · 하드캡" },
  { id: "card-guarded-free", labelKo: "카드 연동 · 85% 차단" },
  { id: "credit-burst-only", labelKo: "₩100만 크레딧 버스트 전용" },
];

const STATE_LABELS_KO = { current: "현재 가동", migration: "이관 진행", target: "확장 레인" } as const;

/** 공급자 목록·GPU 버스트·채택 근거. 구성도를 본 뒤 필요한 사람만 펼친다. */
export function StudioInfraReference() {
  const bt = useBilingual("StudioInfraReference");
  const [safetyFilter, setSafetyFilter] = useState<SafetyFilter>("all");
  const providers = COMMERCIAL_FREE_INFRA_CATALOG.filter((entry) =>
    safetyFilter === "all" || entry.billingSafetyTier === safetyFilter,
  );

  return (
    <>
      <StudioInfraFold title={bt("쓰는 서비스", "Services we use")} icon={INFRA_FOLD_ICONS.providers} count={COMMERCIAL_FREE_INFRA_CATALOG.length}>
        <div role="group" aria-label="과금 안전 등급 필터" className="flex flex-wrap gap-2">
          {SAFETY_FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              aria-pressed={safetyFilter === filter.id}
              onClick={() => setSafetyFilter(filter.id)}
              className="infra-chip"
            >
              {filter.labelKo}
            </button>
          ))}
        </div>
        <p className="m-0 text-sm leading-6 text-fg-2">
          카드 불필요 하드캡형과 카드 연동 85% 차단형을 명확히 분리하고, 퇴역 공급자(Vercel·Render·Neon·Supabase·Oracle),
          2026-12-21 종료 예정인 Aiven Free MySQL, AGPL 제한 라이선스(MinIO 등)를 allowlist 검증으로 배제합니다.
        </p>
        <ul className="infra-rows">
          {providers.map((provider) => (
            <li key={provider.id}>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="m-0 text-base font-bold text-fg">{provider.name}</h3>
                <span className="infra-badge" data-kind={provider.billingSafetyTier}>{BILLING_BADGE_LABELS_KO[provider.billingSafetyTier]}</span>
                <span className="text-xs font-bold text-fg-3">
                  {STATE_LABELS_KO[provider.state]}{provider.coldStartAllowed ? " · 콜드스타트 허용" : ""}
                </span>
              </div>
              <p>{provider.roleKo}</p>
              <p><strong>한도: {provider.freeQuotaSummary}</strong></p>
              <p>차단 가드: {provider.hardGuardSummary}</p>
            </li>
          ))}
        </ul>
      </StudioInfraFold>

      <StudioInfraFold title={bt("큰 GPU를 쓰는 일", "Jobs for the big GPU")} icon={INFRA_FOLD_ICONS.burst} count={ONPOD_CREDIT_BURST_ONLY_WORKLOADS.length}>
        <p className="m-0 text-sm leading-6 text-fg-2">
          Onpod Core API(free)와 PG17(dev)은 콜드스타트를 허용하며 월 정기 유료 지출 ₩0/월을
          유지합니다. 보유 크레딧은 무료 티어·로컬 WebGPU·홈 P2P로 수행할 수 없는 아래 3종
          작업에만 일회성 승인 토큰·월 기본 크레딧(사업자 등록 전 모드: 매월 리셋·현금 구매 불가·커뮤니티
          활동 제한 적립·향후 어드민 패널에서 유료 구독/충전 즉시 전환)·단일 유저 월 5% 독점 방지 한도 안에서 격리 투입합니다.
        </p>
        <ol className="infra-rows">
          {ONPOD_CREDIT_BURST_ONLY_WORKLOADS.map((workload, index) => (
            <li key={workload.id}>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="m-0 text-base font-bold text-fg">{workload.titleKo}</h3>
                <span className="infra-badge" data-kind="credit-burst-only">전용 버스트 #{index + 1}</span>
                <span className="text-xs font-bold tabular-nums text-fg-3">Onpod H100 · ₩4,965/hr</span>
              </div>
              <p>{workload.whyLocalOrFreeInsufficientKo}</p>
              <p>보호 규칙: {workload.privacyRuleKo}</p>
            </li>
          ))}
        </ol>
      </StudioInfraFold>

      <StudioInfraFold title={bt("쓰지 않기로 한 방법", "What we ruled out")} icon={INFRA_FOLD_ICONS.boundaries} count={HONEST_ARCHITECTURE_BOUNDARIES.length}>
        <ul className="infra-rows">
          {HONEST_ARCHITECTURE_BOUNDARIES.map((boundary) => (
            <li key={boundary.id}>
              <h3 className="m-0 text-base font-bold text-fg">배제한 접근: {boundary.rejectedPattern}</h3>
              <p><strong>채택 구조: {boundary.adoptedArchitecture}</strong></p>
              <p>이유: {boundary.reasonKo}</p>
              <p>근거: {boundary.verificationBasisKo}</p>
            </li>
          ))}
        </ul>
      </StudioInfraFold>
    </>
  );
}
