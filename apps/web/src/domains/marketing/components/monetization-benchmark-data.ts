/**
 * 창작자 수익화·수수료·IP 딜룸·팬덤 생태계 8종 상호 비교 벤치마크 데이터 (`/about/technology/monetization-benchmarks`).
 */

import type { DomainBenchmarkDataset } from "./domain-peer-benchmark-types";
import { MONETIZATION_BENCHMARK_SERVICES } from "./monetization-benchmark-services-data";

export const MONETIZATION_BENCHMARK_DATASET: DomainBenchmarkDataset = {
  id: "monetization-benchmarks",
  path: "/about/technology/monetization-benchmarks",
  routeSlug: "monetization-benchmarks",
  testIdPrefix: "monetization-peer",
  eyebrow: {
    ko: "CREATOR MONETIZATION, FEES, IP DEALROOM & FANDOM · PEER-TO-PEER",
    en: "CREATOR MONETIZATION, FEES, IP DEALROOM & FANDOM · PEER-TO-PEER",
  },
  title: {
    ko: "창작자 수익화 · 수수료 · IP 딜룸 · 팬덤 생태계 8종 비교",
    en: "8 Creator Monetization, Fees, IP Dealroom & Fandom Ecosystems Benchmark",
  },
  subtitle: {
    ko: "Postype, Patreon, Pixiv FANBOX, Gumroad, ACON3D, BOOTH, Webtoon Canvas를 수수료 투명성·멤버십·소재 판매·IP 딜룸·독자 트래픽 8대 축으로 대조합니다.",
    en: "Compare Postype, Patreon, Pixiv FANBOX, Gumroad, ACON3D, BOOTH and Webtoon Canvas across 8 monetization, fee transparency, IP VDR and audience axes.",
  },
  honestyBannerTitle: {
    ko: "공개 수수료 정책·기능 기준 상대 평가(0~5) · 대형 플랫폼 트래픽 우위 정직 명시",
    en: "Published-Policy Relative Rubric (0–5) · Honest Credit to Incumbent Audience Scale",
  },
  honestyBannerBody: {
    ko: "점수(0~5)는 각 서비스의 공식 수수료·기능 안내 기준 상대 평가이며 수익 보장이나 미검증 평균 매출을 제시하지 않습니다. Postype·Webtoon Canvas·ACON3D·BOOTH·Patreon이 보유한 기존 대규모 독자·구매자 트래픽과 글로벌 결제망의 강점을 그대로 반영합니다.",
    en: "Scores (0–5) reflect published fee schedules and product features without fabricating creator earnings. Incumbent audience traffic and payment reach at Postype, Webtoon Canvas, ACON3D, BOOTH and Patreon are credited candidly.",
  },
  snapshotNote: {
    ko: "기준일 2026-12-01 · 결제 대행(PG)·앱스토어 수수료와 정산 주기는 각 플랫폼 최신 약관 개정 시 달라질 수 있습니다.",
    en: "Snapshot 2026-12-01 · Payment processing, app-store fees and payout cadences follow each platform's current terms.",
  },
  categories: [
    { id: "korean-fandom", label: { ko: "국내 유료발행·팬덤", en: "Korean Indie Fandom" } },
    { id: "global-membership", label: { ko: "글로벌 정기 후원", en: "Global Membership" } },
    { id: "asset-commerce", label: { ko: "소재·디지털 커머스", en: "Asset & Digital Shop" } },
    { id: "serial-platform", label: { ko: "글로벌 연재 포털", en: "Serial Portal" } },
    { id: "self", label: { ko: "자체 포지션", en: "Self Position" } },
  ],
  axes: [
    {
      id: "fee-transparency",
      label: { ko: "수수료 투명성·정산 구조", en: "Fee Transparency & Split Clarity" },
      shortLabel: { ko: "수수료 투명성", en: "Fee Clarity" },
      description: { ko: "플랫폼·결제 수수료 예측 가능성과 수익 시뮬레이션 투명도", en: "Clarity of platform/payment cuts and predictable net creator payout" },
    },
    {
      id: "membership-early-access",
      label: { ko: "정기 멤버십·유료 선공개", en: "Memberships & Early Access" },
      shortLabel: { ko: "멤버십·선공개", en: "Tiers & Paywall" },
      description: { ko: "월정액 후원 티어, 차기 화 선공개(Early Access), 회차 후원 지원", en: "Recurring supporter tiers, early-access windows and episode tipping" },
    },
    {
      id: "asset-digital-commerce",
      label: { ko: "브러시·3D 소재·디지털 직판", en: "Brush, 3D & Digital Commerce" },
      shortLabel: { ko: "소재·디지털 직판", en: "Asset Commerce" },
      description: { ko: "제작 중 만든 브러시·배경·3D 소품과 PDF를 상업 판매하는 구조", en: "Selling brushes, 3D sets, props and artbooks directly to peers" },
    },
    {
      id: "ip-dealroom-rights",
      label: { ko: "IP 딜룸·판권 VDR 권리 증빙", en: "IP Dealroom & Rights VDR" },
      shortLabel: { ko: "IP 딜룸·VDR", en: "IP Dealroom VDR" },
      description: { ko: "2차 판권·영상화·해외 수출 시 권리 무결성 증빙과 데이터룸 제공", en: "Rights-verified data room for licensing, adaptation and global deals" },
    },
    {
      id: "fandom-retention",
      label: { ko: "팬덤 데이터 분석·리텐션 도구", en: "Fandom Analytics & Retention" },
      shortLabel: { ko: "팬덤 분석·리텐션", en: "Fandom Analytics" },
      description: { ko: "회차 리텐션·구독 전환 애널리틱스, 소식지, 숏폼 컷츠, 캐릭터 소통", en: "Episode retention analytics, newsletters, highlight clips and fan loops" },
    },
    {
      id: "discovery-traffic",
      label: { ko: "기존 독자·구매자 유입 트래픽", en: "Built-In Discovery Traffic" },
      shortLabel: { ko: "기존 유입 트래픽", en: "Built-In Traffic" },
      description: { ko: "외부 홍보 없이 플랫폼 자체 랭킹·검색에서 발생하는 발견 규모", en: "Organic platform reader or buyer demand without external marketing" },
    },
    {
      id: "studio-workflow-link",
      label: { ko: "제작 툴→수익화 원클릭 연계", en: "Studio-to-Monetization Link" },
      shortLabel: { ko: "제작→수익 연계", en: "Studio Link" },
      description: { ko: "작화·슬라이싱·소재 패키징에서 유료 발행·판매로 이어지는 단축", en: "Moving straight from finished canvas/assets to paywall or storefront" },
    },
    {
      id: "global-payout-fx",
      label: { ko: "글로벌 결제·다국어 정산", en: "Global Checkout & Multi-Currency" },
      shortLabel: { ko: "글로벌 결제·정산", en: "Global Payout" },
      description: { ko: "해외 카드·통화 결제, VAT/원천세 대응과 국경 간 정산 편의", en: "Multi-currency buyer checkout, VAT handling and cross-border payouts" },
    },
  ],
  services: MONETIZATION_BENCHMARK_SERVICES,
  presets: [
    {
      id: "monetization-core-four",
      label: { ko: "팬덤·멤버십·직판 핵심 4종", en: "Core Fandom & Direct Sales 4" },
      description: { ko: "Postype · Patreon · FANBOX · Gumroad", en: "Postype · Patreon · FANBOX · Gumroad" },
      serviceIds: ["postype", "patreon", "pixiv-fanbox", "gumroad"],
    },
    {
      id: "asset-and-serial-four",
      label: { ko: "소재 마켓·연재 포털 4종", en: "Asset Stores & Serial Portal 4" },
      description: { ko: "ACON3D · BOOTH · Webtoon Canvas · Gumroad", en: "ACON3D · BOOTH · Webtoon Canvas · Gumroad" },
      serviceIds: ["acon3d-seller", "booth-pm", "webtoon-canvas", "gumroad"],
    },
    {
      id: "fandom-membership-vs-self",
      label: { ko: "멤버십·팬덤 + 자체 비교", en: "Memberships + Optional Self" },
      description: { ko: "Postype · Patreon · FANBOX · ToonStudio", en: "Postype · Patreon · FANBOX · ToonStudio" },
      serviceIds: ["postype", "patreon", "pixiv-fanbox", "toonstudio"],
    },
    {
      id: "ip-and-commerce-vs-self",
      label: { ko: "소재·연재·IP 딜룸 + 자체 비교", en: "Commerce & IP VDR + Self" },
      description: { ko: "ACON3D · Webtoon Canvas · Gumroad · ToonStudio", en: "ACON3D · Webtoon Canvas · Gumroad · ToonStudio" },
      serviceIds: ["acon3d-seller", "webtoon-canvas", "gumroad", "toonstudio"],
    },
  ],
  defaultPresetId: "monetization-core-four",
  selfPositionHeading: {
    ko: "창작자 수익화·IP 영역에서 ToonStudio의 현재 구현(Current)과 향후 목표(Target)",
    en: "ToonStudio Current vs Target Boundary in Monetization & IP",
  },
  selfPositionIntro: {
    ko: "작품 제작과 수익화·판권 증빙을 한 계정에 묶되, 투명한 랭킹과 광고 슬롯의 완전 분리 원칙을 코드 수준에서 강제합니다.",
    en: "Connects studio production with transparent revenue modeling and IP dealrooms while keeping rankings strictly separate from sponsored slots.",
  },
  selfPositionPoints: [
    {
      id: "monetization-current-core",
      maturity: "current",
      title: { ko: "수익 통합 대시보드 · 멤버십 티어 · 얼리 액세스 · 회차 후원", en: "Revenue Aggregator, Membership Tiers, Early Access & Tips" },
      detail: {
        ko: "후원·멤버십·선공개·마켓 수익을 한 화면에서 시뮬레이션·집계하는 도메인 모델과 창작자 정산 UI가 구현돼 있습니다.",
        en: "Ships live domain models and creator dashboards unifying tips, membership tiers, early-access paywalls and market sales.",
      },
    },
    {
      id: "monetization-current-vdr",
      maturity: "current",
      title: { ko: "Rights-Verified IP 딜룸(VDR) · 다포맷 IP 확장 킷", en: "Rights-Verified IP Dealroom (VDR) & IP Expansion Kit" },
      detail: {
        ko: "Rights BOM 검증이 끝난 작품만 영상화·해외 수출 파트너에게 증빙 패키지로 공유하는 IP 딜룸 VDR 모듈을 제공합니다.",
        en: "Provides a Rights-Verified IP Dealroom VDR that packages verified provenance for adaptation and global licensing partners.",
      },
    },
    {
      id: "monetization-target-pg",
      maturity: "target",
      title: { ko: "국내외 PG 실정산 · 다통화 VAT 자동 대행 확대", en: "Live Multi-Currency PG Payouts & Automated Global VAT" },
      detail: {
        ko: "정식 상용 결제망(국내 간편결제 + 해외 카드·세금 대행) 연동과 자동 세금계산서·원천징수 정산 파이프라인을 확대할 계획입니다.",
        en: "Expanding live domestic/global PG settlements, multi-currency payouts and automated tax compliance.",
      },
    },
    {
      id: "monetization-target-traffic",
      maturity: "target",
      title: { ko: "컷츠(Cuts)·공개 랭킹 기반 자생적 독자 발견 생태계 성장", en: "Organic Reader Discovery Growth via Cuts & Open Rankings" },
      detail: {
        ko: "투명 산식 랭킹과 숏폼 컷츠 유입을 키워 기존 대형 플랫폼에 의존하지 않는 창작자 직접 발견 트래픽을 넓히는 것이 목표입니다.",
        en: "Growing organic audience discovery through transparent rankings and short-form Cuts highlight feeds.",
      },
    },
  ],
  insightsHeading: {
    ko: "수익화·생태계 비교에서 도출한 내재화 인사이트",
    en: "Internalization Insights From Monetization & Ecosystem Peers",
  },
  insights: [
    {
      id: "insight-unified-revenue",
      sourceService: "Postype · Patreon",
      title: { ko: "후원·멤버십·선공개·마켓을 한 원장으로 묶는 수익 통합 집계기", en: "Unified Revenue Aggregator Across Tiers, Early Access & Tips" },
      takeaway: {
        ko: "여러 플랫폼에 흩어진 멤버십·선공개·회차 후원 정산을 단일 수익 모델과 시뮬레이터로 통합해 창작자 현금흐름을 투명하게 보여줍니다.",
        en: "Consolidates membership tiers, early-access windows and episode tips into one transparent creator revenue aggregator.",
      },
      evidencePaths: [
        "apps/web/src/domains/monetization/revenue/revenue-aggregator.ts",
        "apps/web/src/domains/monetization/membership/models/membership-model.ts",
        "apps/web/src/domains/monetization/paywall/models/paywall-model.ts",
        "apps/web/src/domains/monetization/tipping/models/tip-model.ts",
      ],
    },
    {
      id: "insight-ip-vdr",
      sourceService: "Webtoon Canvas · ACON3D",
      title: { ko: "제작 권리 영수증을 2차 판권 계약으로 잇는 Rights-Verified IP 딜룸", en: "Rights-Verified IP Dealroom VDR & Multi-Format Expansion" },
      takeaway: {
        ko: "연재 중 축적된 Rights BOM과 세계관 문서를 바로 B2B 판권·영상화 검토용 VDR로 묶어 계약 실사 비용을 줄입니다.",
        en: "Transforms production Rights BOM records and series bibles directly into an auditable B2B IP licensing VDR.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/studio-ip-dealroom-story-and-fandom/rights-verified-ip-dealroom-vdr.ts",
        "apps/web/src/domains/creator/storyworld/studio-ip-expansion.ts",
      ],
    },
  ],
};
